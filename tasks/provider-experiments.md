# Intraday provider comparison

Each local experiment branches from the merged offline replay. Keep the
experiments separate and open one implementation PR for the winning approach.

| Branch | Evidence to collect |
| --- | --- |
| `codex/test/alpaca-feed` | Historical SIP bars requested in batches. Record actual calls, eligible symbols, and age of completed bars. |
| `codex/test/tradier-feed` | Real-time trade events over one read-only market stream. Record symbols observed, event timestamps, and reconnect behavior. |
| `codex/test/yahoo-finance-feed` | Inspect permitted saved responses for valid prices and market timestamps. Run a live probe after confirming permission and access terms. |

Run during comparable U.S. market hours, starting with the same small symbol
set before scaling to the fixed 500-stock manifest. Compare coverage, actual
market data age, upstream request counts, errors, fees, and display rights.
Keep missing prices explicit. Run provider checks privately and keep keys and
real market payloads outside Git. Use fixture checks in the existing CI suites.

## Deployment

Follow the [Render and Vercel deployment plan](deployment-plan.md) for the
public sample demo and frontend PR previews. Run the provider experiments
privately and keep the public deployments on synthetic data during the pilot.
