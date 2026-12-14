# Pingmon

Real-time IPv4 and IPv6 network latency and packet loss dashboard measuring routes from Budapest, Hungary (Magyar Telekom FTTH) to major European cloud regions, CDNs, and Tier-1 backbone networks.

- **Live Dashboard:** [pingmon.pages.dev](https://pingmon.pages.dev)
- **Backend Repository:** [pingmon-backend](https://github.com/kovacsr89/pingmon-backend)
- **OpenWrt Repository:** [pingmon-openwrt](https://github.com/kovacsr89/pingmon-openwrt)

---

## Features

- **Dual-Stack IPv4 & IPv6 Monitoring:** Seamless protocol switching with persistent URL query state (`?proto=`, `?target=`, `?period=`, `?view=`).
- **Multi-Timeframe RRDtool Graphs:** Hourly updated latency and packet loss charts across **24-hour**, **7-day**, and **30-day** windows.
- **Interactive Metrics Table:** Sortable breakdown of current RTT, period average, min/max latency, transmitted/received packet counts, and packet loss severity highlighting.
- **Network Directory:** Dedicated view (labeled *Végpontok* in the Hungarian UI) listing ASNs, PeeringDB and Looking Glass links, and all monitored IPv4/IPv6 endpoints with one-click clipboard copy.
- **Adaptive Dark & Light Themes:** Zero-flash theme initialization (`js/theme.js`) that synchronizes UI colors with matching dark/light RRDtool chart renders.
- **Zero-Dependency Frontend:** Built entirely with vanilla HTML, CSS, and JavaScript, with no frameworks, bundlers, or build steps required.

---

## Monitored Networks

Both IPv4 and IPv6 monitoring are active. Endpoint availability varies by provider; Google Cloud targets are currently IPv4-only.

| Category | Providers / Networks |
| :--- | :--- |
| **Cloud** | AWS, Google Cloud *(IPv4)*, Microsoft Azure, Oracle Cloud (OCI) |
| **CDN** | Akamai, Amazon CloudFront, Bunny, Cloudflare (Free & Enterprise), Fastly, Gcore, Google Cloud CDN |
| **Tier-1 Backbones** | Arelion, Cogent, Colt, Hurricane Electric, NTT, RETN, Tata Communications |

---

## System Architecture

```text
+-----------------------+      WireGuard      +----------------------------+
|    OpenWrt Router     | ------------------> |         Linux VPS          |
|  fping (8s intervals)   |    2-min batches    |  Python Ingest + RRDtool   |
+-----------------------+                     +-------------+--------------+
                                                            |
                                                            | Hourly PNG + JSON
                                                            v
+-----------------------+     R2 Binding      +----------------------------+
|    Web Browser UI     | <------------------ |   Cloudflare Pages & R2    |
|  (Static + Edge Fn)   |    /charts & /api   |    Zero-egress storage     |
+-----------------------+                     +----------------------------+
```

1. **Probing (OpenWrt):** `fping` collects 12 samples per endpoint at 8-second intervals in each 2-minute cycle and delivers the batches over WireGuard.
2. **Aggregation & Rendering (VPS):** A lightweight Python ingest service stores samples in RRDtool databases and renders hourly PNG charts (`_dark.png` / `_light.png`) alongside JSON statistics.
3. **Edge Delivery (Cloudflare):** Artifacts are uploaded to Cloudflare R2 and served under the same origin via Cloudflare Pages Functions.

Probes run at 8-second intervals, while the 12 results from each 120-second measurement cycle are mapped to consecutive 10-second RRDtool time slots. These timestamps are logical storage slots, not exact ICMP transmission times.

---

## Public API & Chart Endpoints

All data artifacts are served directly from Cloudflare R2 via Cloudflare Pages Functions under `https://pingmon.pages.dev`. Datasets are regenerated hourly, with backend processing scheduled to begin at minute `:02` and updated artifacts typically available before minute `:03`; the frontend appends an hourly cache-key query parameter (`?t=YYYY-M-D-H`).

### 1. Network Directory

```http
GET /api/networks.json
```

Returns metadata, ASN identifiers, external links, and all probed IPv4/IPv6 endpoints grouped by provider.

The following JSON is an illustrative example, not live measurement data.

```json
{
  "generated_at": 1797170520,
  "networks": {
    "aws": {
      "name": "Amazon Web Services",
      "asn": "AS16509",
      "group": "cloud",
      "website": "https://aws.amazon.com",
      "peeringdb": "https://www.peeringdb.com/net/1418",
      "looking_glass": null,
      "target_count": {
        "ipv4": 8,
        "ipv6": 8
      },
      "targets": {
        "ipv4": [
          {
            "label": "Frankfurt (eu-central-1)",
            "host": "3.120.0.0"
          }
        ],
        "ipv6": [
          {
            "label": "Frankfurt (eu-central-1)",
            "host": "2a05:d014::ec2"
          }
        ]
      }
    }
  }
}
```

### 2. Target Latency & Packet Loss Statistics

```http
GET /charts/{proto}/{target}_{period}.json
```

| Parameter | Allowed Values |
| :--- | :--- |
| `{proto}` | `ipv4`, `ipv6` |
| `{target}` | `aws`, `gc` *(IPv4 only)*, `azure`, `oc`, `cdn`, `arelion`, `cogent`, `colt`, `he`, `ntt`, `retn`, `tata` |
| `{period}` | `1d` (24 hours), `7d` (7 days), `30d` (30 days) |

The following statistics are illustrative example values, not live measurements.

```json
{
  "updated_at": 1797170520,
  "summary": {
    "fastest": {
      "label": "Frankfurt (eu-central-1)",
      "current_ms": 14.5
    },
    "avg_ms": 27.34,
    "min_loss_pct": 0.0,
    "max_loss_pct": 0.0
  },
  "targets": [
    {
      "id": "eu_central_1",
      "label": "Frankfurt (eu-central-1)",
      "color": "#38bdf8",
      "current_ms": 14.5,
      "avg_ms": 14.62,
      "min_ms": 14.1,
      "max_ms": 18.4,
      "tx": 360,
      "rx": 360,
      "loss_pct": 0.0
    }
  ]
}
```

### 3. Rendered RRDtool Chart Images

```http
GET /charts/{proto}/{target}_{period}_{theme}.png
```

Returns the `1553 × 394` px RRDtool PNG graph for the given `{proto}`, `{target}`, `{period}`, and `{theme}` (`dark` or `light`).

---

## Repository Structure

```text
├── css/
│   └── styles.css              # Responsive layout, theme variables, and table/card styling
├── favicon/
│   ├── apple-touch-icon.png
│   └── favicon.svg
├── functions/
│   ├── api/
│   │   └── [[path]].js         # Cloudflare Pages Function proxying JSON API responses from R2
│   └── charts/
│       └── [[path]].js         # Cloudflare Pages Function proxying RRD PNG charts from R2
├── img/
│   └── og-image.png            # Open Graph social preview image
├── js/
│   ├── main.js                 # Routing, data fetching, sorting, directory rendering, auto-refresh
│   └── theme.js                # Synchronous theme loader to prevent flash of unstyled content
├── .gitattributes
├── .gitignore
├── LICENSE                     # MIT license
├── favicon.ico
├── index.html                  # Single-page application shell
└── README.md                   # Project documentation
```

---

## License

This project is open source and available under the [MIT License](LICENSE).