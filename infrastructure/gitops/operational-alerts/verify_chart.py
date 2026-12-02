"""Helm compatibility checks, then run actual rendered provisioning in Docker."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

import yaml  # Verification only; not a production dependency.


def run(*args, expect_success=True):
    result = subprocess.run(args, capture_output=True, text=True, encoding="utf-8")
    if (result.returncode == 0) != expect_success:
        raise AssertionError("Unexpected result from " + str(args[0]) + ": " + result.stderr)
    return result.stdout


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--helm", required=True)
    parser.add_argument("--baseline", default="de8e225c30d1e156347379b59cb9c34b73dafe37",
                        help="Fetched base commit whose rendered resources must remain unchanged")
    args = parser.parse_args()
    repo = Path(__file__).resolve().parents[3]
    chart_path = "infrastructure/gitops/charts/observability"
    chart = repo / chart_path
    base = run("git", "-C", str(repo), "rev-parse", "--verify", args.baseline + "^{commit}").strip()
    run("git", "-C", str(repo), "merge-base", "--is-ancestor", base, "HEAD")
    environments = repo / "infrastructure/gitops/environments"
    prod = environments / "prod/observability.json"
    load = lambda text: [doc for doc in yaml.safe_load_all(text) if doc]
    identify = lambda docs: {(d["kind"], d["metadata"]["name"]): d for d in docs}
    with tempfile.TemporaryDirectory(prefix="issue187-chart-") as directory:
        root = Path(directory)
        baseline = root / "baseline"
        for path in run("git", "-C", str(repo), "ls-tree", "-r", "--name-only", base, chart_path).splitlines():
            target = baseline / Path(path).relative_to(chart_path)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(run("git", "-C", str(repo), "show", base + ":" + path), encoding="utf-8")
        # prod values gained #187 rules, so compare the chart change with the baseline's own prod values.
        base_prod = root / "base-prod.json"
        base_prod.write_text(run("git", "-C", str(repo), "show", base + ":" + prod.relative_to(repo).as_posix()), encoding="utf-8")
        # #984 enables dashboards in local/prod values; disable them on both sides
        # so baselines containing #984 are compared under the same conditions too.
        no_dashboards = ["--set", "grafana.dashboards.enabled=false"]
        local = ["-f", str(environments / "local/observability.yaml")]
        # #730 enables a scrape and Grafana rules in kind only. Compare local with
        # those features off, then check the actual enabled local values below.
        local_compat = [*local, "--set", "prometheus.retrainJobMetrics.enabled=false,grafana.alerting.enabled=false"]
        for extra in ([], local_compat, ["-f", str(base_prod)]):
            before = load(run(args.helm, "template", "observability", str(baseline), "--namespace", "observability", *extra, *no_dashboards))
            after = load(run(args.helm, "template", "observability", str(chart), "--namespace", "observability", *extra, *no_dashboards))
            # Source filenames can reorder resources, so compare by Kubernetes identity.
            assert identify(before) == identify(after), "Existing default/local/prod resources changed"
            run(args.helm, "lint", "--strict", str(chart), *extra)
        print("PASS default, local compatibility and baseline-prod resources match " + base, flush=True)
        run(args.helm, "lint", "--strict", str(chart), "-f", str(prod))
        prod_rendered = identify(load(run(args.helm, "template", "observability", str(chart), "--namespace", "observability", "-f", str(prod))))
        assert "rabbitmq-dlq" in prod_rendered["ConfigMap", "prometheus-config"]["data"]["prometheus.yml"]
        print("PASS current prod values lint and enable the DLQ scrape", flush=True)
        # Tempo: Collector pipeline, datasource, policies, and Pod rolls for config that is read only at start.
        collector = yaml.safe_load(prod_rendered["ConfigMap", "otel-collector-config"]["data"]["config.yaml"])
        assert collector["service"]["pipelines"]["traces"]["exporters"] == ["otlp/tempo"]
        # #784: a dead Tempo must not make the Collector refuse metrics. Traces use their own, lower
        # memory limiter, and the Tempo exporter holds a byte-capped queue with a bounded retry.
        pipelines, processors = collector["service"]["pipelines"], collector["processors"]
        assert pipelines["metrics"]["processors"] == ["memory_limiter", "batch"]
        assert pipelines["traces"]["processors"] == ["memory_limiter/traces", "transform/trace_urls", "batch"]
        # #900: Toss billing/cancel keys and Google callback codes are masked before export.
        # Callback conditions and URL replacements live in separate statement groups.
        redact = "\n".join(rule for group in processors["transform/trace_urls"]["trace_statements"]
                           for field in ("conditions", "statements") for rule in group.get(field, []))
        for rule in ('"/v1/billing/{billingKey}"', '"/v1/payments/{paymentKey}/cancel"',
                     'delete_key(attributes, "url.query")', "/auth/google/(reauth/)?callback([/?#]|$$)"):
            assert rule in redact, rule
        trace_limit = processors["memory_limiter/traces"]["limit_mib"]
        assert trace_limit < processors["memory_limiter"]["limit_mib"] * 0.8  # below the metrics soft limit
        tempo_exporter = collector["exporters"]["otlp/tempo"]
        assert tempo_exporter["sending_queue"]["sizer"] == "bytes"
        assert tempo_exporter["sending_queue"]["queue_size"] <= trace_limit * 1048576 // 4
        assert tempo_exporter["retry_on_failure"]["max_elapsed_time"] == "30s"
        collector_annotations = prod_rendered["Deployment", "otel-collector"]["spec"]["template"]["metadata"]["annotations"]
        assert "ops784/trace-limits" in collector_annotations
        assert collector_annotations["ops900/trace-redaction"] == "enabled"
        tempo_config = yaml.safe_load(prod_rendered["ConfigMap", "tempo-config"]["data"]["tempo.yaml"])
        assert tempo_config["ingester"]["max_block_bytes"] <= 128 * 1048576
        assert tempo_config["overrides"]["defaults"]["ingestion"]["rate_limit_bytes"] > 0
        tempo_container = prod_rendered["Deployment", "tempo"]["spec"]["template"]["spec"]["containers"][0]
        assert tempo_container["resources"]["limits"]["memory"] == "1Gi"
        assert {e["name"]: e["value"] for e in tempo_container["env"]}["GOMEMLIMIT"] == "800MiB"
        print("PASS prod Collector isolates trace backpressure from metrics; Tempo memory and intake are bounded", flush=True)
        sources = yaml.safe_load(prod_rendered["ConfigMap", "grafana-datasources"]["data"]["prometheus.yaml"])["datasources"]
        assert [(d["name"], d["uid"]) for d in sources] == [("Prometheus", "prometheus"), ("Tempo", "tempo")]
        assert ("NetworkPolicy", "tempo") in prod_rendered and ("PersistentVolumeClaim", "tempo-data") in prod_rendered
        egress = lambda name: [p["podSelector"]["matchLabels"].get("app.kubernetes.io/name") for rule in
                               prod_rendered["NetworkPolicy", name]["spec"]["egress"] for p in rule["to"] if "podSelector" in p]
        assert "tempo" in egress("otel-collector") and "tempo" in egress("grafana")
        for name, key in (("otel-collector", "ops187/tempo-traces"), ("grafana", "ops187/tempo-datasource")):
            assert prod_rendered["Deployment", name]["spec"]["template"]["metadata"]["annotations"][key] == "enabled"
        app_chart = repo / "infrastructure/gitops/charts/app-service"
        for service, java in (("core-service", True), ("learning-service", True), ("report-worker", False)):
            pod = identify(load(run(args.helm, "template", service, str(app_chart), "-f",
                                    str(environments / "prod" / (service + ".json")), "-f",
                                    str(environments / "prod/images" / (service + ".json")))))["Deployment", service]
            env = {e["name"]: e.get("value") for e in pod["spec"]["template"]["spec"]["containers"][0]["env"]}
            assert env["OTEL_TRACES_EXPORTER"] == "otlp" and env["OTEL_SERVICE_NAME"] == service
            assert env["OTEL_EXPORTER_OTLP_ENDPOINT"] == "http://otel-collector.observability.svc.cluster.local:4318"
            # A JAVA_TOOL_OPTIONS from values must not replace the agent flag.
            assert ("-javaagent:/otel/javaagent.jar" in env.get("JAVA_TOOL_OPTIONS", "")) is java
        print("PASS prod values enable Tempo and OTLP trace export for core, learning and report-worker", flush=True)

        # #984: local and prod provision the expression toxicity dashboard from the chart's dashboards/ folder.
        run(args.helm, "lint", "--strict", str(chart), *local)
        local_rendered = identify(load(run(args.helm, "template", "observability", str(chart), "--namespace", "observability", *local)))
        local_scrape = yaml.safe_load(local_rendered["ConfigMap", "prometheus-config"]["data"]["prometheus.yml"])
        retrain_scrape = next(job for job in local_scrape["scrape_configs"] if job["job_name"] == "tox-retrain-state")
        assert retrain_scrape["static_configs"] == [{"targets": ["127.0.0.1:8080"]}]
        role = local_rendered["Role", "tox-retrain-state"]
        assert role["metadata"]["namespace"] == "app"
        assert role["rules"] == [{"apiGroups": ["batch"], "resources": ["jobs", "cronjobs"], "verbs": ["list", "watch"]}]
        local_alerts = yaml.safe_load(local_rendered["ConfigMap", "grafana-alerting"]["data"]["alerting.yaml"])
        assert {"tox-retrain-failed", "tox-retrain-missed"} <= {rule["uid"] for group in local_alerts["groups"] for rule in group["rules"]}
        assert not local_alerts.get("contactPoints") and not local_alerts.get("policies")
        local_grafana = local_rendered["Deployment", "grafana"]["spec"]["template"]["spec"]["containers"][0]
        assert "DISCORD_WEBHOOK_URL" not in {env["name"] for env in local_grafana["env"]}
        print("PASS local retraining scrape, namespace-scoped read permissions and Grafana rules without Discord", flush=True)
        # #730 prod: the same scrape and rules, with a standard NetworkPolicy to the EKS API server instead of Calico.
        prod_scrape = yaml.safe_load(prod_rendered["ConfigMap", "prometheus-config"]["data"]["prometheus.yml"])
        assert any(job["job_name"] == "tox-retrain-state" for job in prod_scrape["scrape_configs"])
        assert prod_rendered["Role", "tox-retrain-state"]["rules"] == role["rules"]
        api_policy = prod_rendered["NetworkPolicy", "tox-retrain-state-api"]
        assert api_policy["apiVersion"] == "networking.k8s.io/v1" and api_policy["spec"]["policyTypes"] == ["Egress"]
        assert [p["port"] for rule in api_policy["spec"]["egress"] for p in rule["ports"]] == [443]
        assert local_rendered["NetworkPolicy", "tox-retrain-state-api"]["apiVersion"] == "projectcalico.org/v3"
        prod_alerts = yaml.safe_load(prod_rendered["ConfigMap", "grafana-alerting"]["data"]["alerting.yaml"])
        prod_rules = {rule["uid"]: rule for group in prod_alerts["groups"] for rule in group["rules"]}
        local_rules = {rule["uid"]: rule for group in local_alerts["groups"] for rule in group["rules"]}
        for uid in ("tox-retrain-failed", "tox-retrain-missed"):
            assert prod_rules[uid]["data"] == local_rules[uid]["data"], uid + " must match the kind-verified rule"
        assert prod_alerts.get("contactPoints") and prod_alerts.get("policies")
        print("PASS prod retraining scrape, EKS API egress and the kind-verified rules routed to Discord", flush=True)
        for rendered in (local_rendered, prod_rendered):
            data = rendered["ConfigMap", "grafana-dashboards"]["data"]
            provider = yaml.safe_load(data["provider.yaml"])["providers"][0]
            assert provider["type"] == "file" and provider["options"]["path"] == "/etc/grafana/dashboards"
            dashboard = json.loads(data["expression-toxicity.json"])
            exprs = [t["expr"] for panel in dashboard["panels"] for t in panel["targets"]]
            assert dashboard["uid"] == "expression-toxicity" and all("expression_toxicity_checks_total" in e for e in exprs)
            assert all(t["datasource"]["uid"] == "prometheus" for panel in dashboard["panels"] for t in panel["targets"])
            # #1028: LLM call latency, errors and tokens from core llm.call.* metrics.
            llm = json.loads(data["llm-calls.json"])
            llm_exprs = [t["expr"] for panel in llm["panels"] for t in panel["targets"]]
            assert llm["uid"] == "llm-calls" and all(re.search(r"llm_call_(duration_seconds_(bucket|count)|tokens_total)", e) for e in llm_exprs)
            assert all(t["datasource"]["uid"] == "prometheus" for panel in llm["panels"] for t in panel["targets"])
            # #1030: ai-service judgment, analysis fallback and guard counters over a 24h window.
            ai = json.loads(data["ai-quality.json"])
            ai_exprs = [t["expr"] for panel in ai["panels"] for t in panel["targets"]]
            assert ai["uid"] == "ai-quality" and all(re.search(r"ai_(judgment_results|analysis_fallbacks|guard_blocked)_total|llm_user_ratings_total", e) for e in ai_exprs)
            assert all("[24h]" in e and "$__rate_interval" not in e for e in ai_exprs)
            assert {"ai_judgment_results_total", "ai_analysis_fallbacks_total", "ai_guard_blocked_total"} <= {
                name for e in ai_exprs for name in re.findall(r"ai_\w+_total", e)}
            # #1163: analysis answer ratings from core, analysis call type only
            ratings = [e for e in ai_exprs if "llm_user_ratings_total" in e]
            assert ratings and all('call_type="analysis"' in e for e in ratings)
            assert any('rating="GOOD"' in e and "by (prompt_version)" in e for e in ratings)
            assert all(t["datasource"]["uid"] == "prometheus" for panel in ai["panels"] for t in panel["targets"])
            grafana = rendered["Deployment", "grafana"]["spec"]["template"]["spec"]
            mounts = {m["name"]: m["mountPath"] for m in grafana["containers"][0]["volumeMounts"]}
            assert mounts["dashboard-provider"] == "/etc/grafana/provisioning/dashboards"
            assert mounts["dashboards"] == "/etc/grafana/dashboards"
            assert {v["name"] for v in grafana["volumes"] if v.get("configMap", {}).get("name") == "grafana-dashboards"} == {"dashboard-provider", "dashboards"}
        print("PASS local and prod values provision the expression toxicity, LLM call and AI quality dashboards", flush=True)

        # Accelerated copy of the prod rules; not operating thresholds.
        alerting = json.loads(prod.read_text(encoding="utf-8"))["grafana"]["alerting"]
        # tox-retrain rules read kube-state-metrics, which this Docker check does not run (checked in kind, #730).
        rules = [dict(rule, **{"for": "10s"}) for rule in alerting["rules"] if not rule["uid"].startswith("tox-retrain-")]
        unpriced = next(rule for rule in rules if rule["uid"] == "llm-unpriced-calls")
        # #764: only newly added unpriced calls fire; a 1h window would keep the test firing for an hour.
        assert unpriced["expr"] == "max(delta(llm_usage_month_to_date_unpriced_calls[1h]))"
        unpriced["expr"] = unpriced["expr"].replace("[1h]", "[1m]")
        backlog = next(rule for rule in rules if "rabbitmq_queue_messages_ready" in rule["expr"])
        backlog["threshold"] = 10
        # #1031: Monday window gate (Sun 23:30-Mon 02:00 KST in UTC). verify.py checks the gate itself
        # with Prometheus at fixed times; the accelerated copy evaluates always on a 1m window.
        explanation_gate = ("and on() (day_of_week() == 0 and ((hour() == 14 and minute() >= 30)"
                            " or (hour() >= 15 and hour() < 17)))")
        for uid in ("report-explanation-not-included", "report-explanation-none-included"):
            explanation = next(rule for rule in rules if rule["uid"] == uid)
            assert explanation["expr"].endswith(" " + explanation_gate) and "[30m]" in explanation["expr"]
            assert explanation.get("noDataState") == "OK", "outside the window the gate returns no data"
            explanation["expr"] = (explanation["expr"].replace(explanation_gate, "and on() vector(1)")
                                   .replace("[30m]", "[1m]"))
        values = {"prometheus": {"rabbitmqDlqMetrics": {"enabled": True}},
                  "grafana": {"alerting": {"enabled": True, "discordSecretName": "issue187-test",
                                           "interval": "10s", "groupWait": "1s", "groupInterval": "10s",
                                           "repeatInterval": "300s", "rules": rules}}}
        values_file = root / "values.json"
        values_file.write_text(json.dumps(values), encoding="utf-8")
        run(args.helm, "lint", "--strict", str(chart), "-f", str(values_file))
        rendered = load(run(args.helm, "template", "observability", str(chart), "--namespace", "observability", "-f", str(values_file)))
        by_name = identify(rendered)
        provisioning = yaml.safe_load(by_name["ConfigMap", "grafana-alerting"]["data"]["alerting.yaml"])
        assert [r["uid"] for r in provisioning["groups"][0]["rules"]] == [r["uid"] for r in rules]
        no_data = {r["uid"]: r["noDataState"] for r in provisioning["groups"][0]["rules"]}
        assert {u for u, state in no_data.items() if state == "OK"} == {r["uid"] for r in rules if r.get("noDataState") == "OK"}
        assert all(state in ("OK", "NoData") for state in no_data.values())
        assert provisioning["groups"][0]["interval"] == "10s"
        datasource = by_name["ConfigMap", "grafana-datasources"]["data"]["prometheus.yaml"]
        pod = by_name["Deployment", "grafana"]["spec"]["template"]["spec"]
        container = next(c for c in pod["containers"] if c["name"] == "grafana")
        secret = next(e for e in container["env"] if e["name"] == "DISCORD_WEBHOOK_URL")["valueFrom"]["secretKeyRef"]
        assert secret["name"] == "issue187-test" and secret.get("optional") is not True
        assert any(v.get("configMap", {}).get("name") == "grafana-alerting" for v in pod["volumes"])
        print("PASS enabled values render alerting provisioning, mount and required webhook Secret", flush=True)
        scrape = yaml.safe_load(by_name["ConfigMap", "prometheus-config"]["data"]["prometheus.yml"])
        dlq_job = next(j for j in scrape["scrape_configs"] if j["job_name"] == "rabbitmq-dlq")
        assert dlq_job["metrics_path"] == "/metrics/detailed"
        assert dlq_job["params"] == {"family": ["queue_coarse_metrics"]}
        assert [j["job_name"] for j in scrape["scrape_configs"]] == ["otel-collector", "rabbitmq", "rabbitmq-dlq"]
        # Without a Pod template change an upgrade leaves Prometheus on the old scrape config.
        prometheus_pod = by_name["Deployment", "prometheus"]["spec"]["template"]["metadata"]
        assert prometheus_pod.get("annotations", {}).get("ops187/rabbitmq-dlq-scrape") == "enabled"
        keep = dlq_job["metric_relabel_configs"][0]
        definitions = json.loads((repo / "infrastructure/gitops/charts/platform-data/files/rabbitmq/definitions.json")
                                 .read_text(encoding="utf-8"))
        queues = [q["name"] for q in definitions["queues"]]
        # Prometheus anchors relabel regexes; separator ';' joins source label values.
        kept = [q for q in queues if re.fullmatch(keep["regex"], "rabbitmq_detailed_queue_messages;" + q)]
        expected = [q for q in queues if q.endswith(".dlq")]
        assert expected and kept == expected, "DLQ relabel must keep exactly the defined <queue>.dlq queues"
        assert not re.fullmatch(keep["regex"], "rabbitmq_detailed_queue_messages_ready;" + expected[0])
        print("PASS DLQ scrape keeps only total messages of " + str(len(expected)) + " defined <queue>.dlq queues", flush=True)
        invalid = json.loads(json.dumps(values))
        invalid["prometheus"]["rabbitmqDlqMetrics"]["enabled"] = False
        invalid_file = root / "invalid.json"
        invalid_file.write_text(json.dumps(invalid), encoding="utf-8")
        run(args.helm, "template", "observability", str(chart), "-f", str(invalid_file), expect_success=False)
        print("PASS Helm rejects a DLQ rule without its scrape job", flush=True)
        bundle = root / "bundle.json"
        bundle.write_text(json.dumps({
            "alerting": provisioning, "datasource_text": datasource, "dlq_job": dlq_job,
            "explanation_gate": explanation_gate,
            "titles": {"target": next(r["title"] for r in rules if "up{" in r["expr"]), "backlog": backlog["title"],
                       **{key: next(r["title"] for r in rules if r["uid"] == uid) for key, uid in (
                           ("dlq", "rabbitmq-dlq-depth"), ("budget", "llm-budget-80"), ("unpriced", "llm-unpriced-calls"),
                           ("missing", "app-metrics-missing"), ("auth_errors", "http-auth-errors"),
                           ("auth_latency", "http-auth-latency"),
                           ("explanation_ratio", "report-explanation-not-included"),
                           ("explanation_none", "report-explanation-none-included"))}}}), encoding="utf-8")
        subprocess.run([sys.executable, str(Path(__file__).with_name("verify.py")), "--chart-bundle", str(bundle)], check=True)


if __name__ == "__main__":
    main()
