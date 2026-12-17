# Benchmark workload mix

This pack helps a reviewer check two document conversion benchmarks when the
systems processed different kinds of workbooks. A passes more of the jobs in
each sheet-count group. B has the higher pooled rate because its queue contains
more of the easier group.

| Result | A | B |
| --- | ---: | ---: |
| Single-sheet | 9/10 (90%) | 72/90 (80%) |
| Multi-sheet | 54/90 (60%) | 5/10 (50%) |
| Observed total | 63/100 (63%) | 77/100 (77%) |
| Both weighted 50% single-sheet and 50% multi-sheet | 75% | 65% |
| Both weighted 30% single-sheet and 70% multi-sheet | 69% | 59% |

The fixture is synthetic. The pack contains three original notes and the
test recalculates the table from the fixture. The three notes are useful
together when a reviewer asks which comparison matches their next workload.

## Reproduce locally

From the repository root, use Node.js 20 or newer. The output directory must
be new.

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm run build --workspace @knolo/box
npm run build --workspace @knolo/exchange
npm run build --workspace @knolo/mcp
node examples/benchmark-mix-pack/run.mjs ./benchmark-mix-output
```

The example builds and exports the image with `knolo-box`, pins it in a read-only
MCP session and searches for `workload mix`. It checks that the retrieved evidence
gives the 75% and 65% balanced estimates. It exports the query bundle and then runs
`knolo receipt verify` and `knolo receipt cite` against the pinned image.
The output includes the recalculated rates, pin and both CLI results.

## Verify the bundled run

With the workspaces built as above, check the exported image and query bundle
from this directory. The outputs are recorded in [proof.json](proof/proof.json).

```bash
node ../../packages/cli/bin/knolo.mjs receipt verify proof/benchmark-mix.receipt.json --pack proof/files.v5
node ../../packages/cli/bin/knolo.mjs receipt cite proof/benchmark-mix.receipt.json --pack proof/files.v5
```

A receipt checks the image, recorded search and evidence bytes. Use the
fixture and the calculation to evaluate the statistical comparison. See
[Portable receipt bundle](../../docs/guides/receipt-bundle.md).

This example is available under the repository's [Apache-2.0 license](../../LICENSE).
