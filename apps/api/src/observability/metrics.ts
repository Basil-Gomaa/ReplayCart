interface RequestMetric {
  count: number;
  durationMs: number;
}

const escapeLabel = (value: string): string =>
  value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n");

export class Metrics {
  private readonly requests = new Map<string, RequestMetric>();

  observe(method: string, route: string, statusCode: number, durationMs: number): void {
    const key = JSON.stringify([method, route, statusCode]);
    const current = this.requests.get(key) ?? { count: 0, durationMs: 0 };
    current.count += 1;
    current.durationMs += durationMs;
    this.requests.set(key, current);
  }

  render(): string {
    const lines = [
      "# HELP replaycart_http_requests_total Completed HTTP requests.",
      "# TYPE replaycart_http_requests_total counter",
    ];
    for (const [key, metric] of this.requests) {
      const [method, route, status] = JSON.parse(key) as [string, string, number];
      const labels =
        'method="' + escapeLabel(method) +
        '",route="' + escapeLabel(route) +
        '",status="' + status + '"';
      lines.push("replaycart_http_requests_total{" + labels + "} " + metric.count);
    }
    lines.push(
      "# HELP replaycart_http_request_duration_ms_sum Total request duration in milliseconds.",
      "# TYPE replaycart_http_request_duration_ms_sum counter",
    );
    for (const [key, metric] of this.requests) {
      const [method, route, status] = JSON.parse(key) as [string, string, number];
      const labels =
        'method="' + escapeLabel(method) +
        '",route="' + escapeLabel(route) +
        '",status="' + status + '"';
      lines.push(
        "replaycart_http_request_duration_ms_sum{" +
          labels +
          "} " +
          metric.durationMs.toFixed(3),
      );
      lines.push(
        "replaycart_http_request_duration_ms_count{" + labels + "} " + metric.count,
      );
    }
    return lines.join("\n") + "\n";
  }
}

