import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createKnoloMcp } from '@knolo/mcp';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = fileURLToPath(
  new URL('../../packages/cli/bin/knolo.mjs', import.meta.url)
);
const box = fileURLToPath(
  new URL('../../packages/box/bin/knolo-box.mjs', import.meta.url)
);
const imageId = 'benchmark-mix';
const agentId = 'benchmark-reviewer';

function benchmarkRates(fixture) {
  return fixture.converters.map(({ name, results }) => {
    assert.equal(results.length, fixture.strata.length);
    for (const { passed, attempted } of results) {
      assert.ok(Number.isInteger(passed) && Number.isInteger(attempted));
      assert.ok(attempted > 0 && passed >= 0 && passed <= attempted);
    }
    const byStratum = results.map(
      ({ passed, attempted }) => (100 * passed) / attempted
    );
    const passed = results.reduce((sum, row) => sum + row.passed, 0);
    const attempted = results.reduce((sum, row) => sum + row.attempted, 0);
    const standardised = fixture.targetMixes.map(({ weights }) => {
      assert.equal(weights.length, byStratum.length);
      assert.ok(weights.every((weight) => weight >= 0));
      assert.equal(
        weights.reduce((sum, weight) => sum + weight, 0),
        100
      );
      return (
        weights.reduce((sum, weight, i) => sum + weight * byStratum[i], 0) / 100
      );
    });
    return {
      name,
      byStratum,
      pooled: (100 * passed) / attempted,
      standardised,
    };
  });
}

function run(cwd, program, args) {
  return execFileSync(process.execPath, [program, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 20_000,
  });
}

if (process.argv.length !== 3) {
  throw new Error(
    'Usage: node examples/benchmark-mix-pack/run.mjs <new-output-directory>'
  );
}
const out = path.resolve(process.argv[2]);
const fixture = JSON.parse(
  await readFile(path.join(here, 'benchmark.json'), 'utf8')
);
const rates = benchmarkRates(fixture);
assert.deepEqual(rates, [
  { name: 'A', byStratum: [90, 60], pooled: 63, standardised: [75, 69] },
  { name: 'B', byStratum: [80, 50], pooled: 77, standardised: [65, 59] },
]);

await mkdir(out);
const boxConfig = {
  output: 'box',
  grokHome: 'empty-home',
  agents: [agentId],
  agentId,
  sessionId: 'benchmark-mix-demo',
  autoRebuild: false,
  scopes: {
    files: { roots: [path.join(here, 'notes')] },
    skills: { roots: [] },
    memory: { roots: [] },
    transcripts: { roots: [] },
  },
};
await writeFile(path.join(out, 'box.json'), JSON.stringify(boxConfig));
run(out, box, ['build', '--config', 'box.json']);
run(out, box, [
  'export',
  '--config',
  'box.json',
  '--out',
  'shared',
  '--license',
  'Apache-2.0',
]);
const { scopes } = JSON.parse(
  await readFile(path.join(out, 'box/pins.json'), 'utf8')
);
assert.deepEqual(Object.keys(scopes), ['files']);
const imageName = 'shared/files.v5';
const bytes = await readFile(path.join(out, imageName));
const pin = {
  byteSha256: scopes.files.sha256,
  stateRoot: scopes.files.stateRoot,
};
assert.equal(createHash('sha256').update(bytes).digest('hex'), pin.byteSha256);
const policyName = 'box/policy.json';
const { server } = await createKnoloMcp({
  agentId,
  auditDir: path.join(out, 'audit'),
  mounts: [
    {
      id: imageId,
      agents: [agentId],
      path: path.join(out, imageName),
      policyPath: path.join(out, policyName),
      principal: 'box:reader',
      sha256: pin.byteSha256,
      stateRoot: pin.stateRoot,
    },
  ],
});
const client = new Client({ name: 'benchmark-mix-example', version: '1.0.0' });
const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

try {
  await Promise.all([
    client.connect(clientTransport),
    server.connect(serverTransport),
  ]);
  const result = await client.callTool({
    name: 'knolo_search',
    arguments: { query: 'workload mix', imageIds: [imageId] },
  });
  assert.notEqual(result.isError, true, JSON.stringify(result));
  const { hits, receipts } = result.structuredContent;
  assert.ok(
    hits.some(({ excerpt }) => /75% and B estimates 65%/.test(excerpt))
  );
  assert.equal(receipts.length, 1);

  const bundle = 'benchmark-mix.receipt.json';
  run(out, cli, [
    'receipt',
    'export',
    receipts[0].receiptId,
    '--audit-dir',
    'audit',
    '--policy',
    policyName,
    '--out',
    bundle,
    '--redact',
  ]);
  const verify = JSON.parse(
    run(out, cli, ['receipt', 'verify', bundle, '--pack', imageName])
  );
  const cite = JSON.parse(
    run(out, cli, ['receipt', 'cite', bundle, '--pack', imageName])
  );
  assert.equal(verify.ok, true);
  assert.equal(verify.integrity, 'record-and-replay');
  assert.equal(cite.version, 'knolo-verified-answer-v1');
  assert.equal(cite.pack.byteSha256, pin.byteSha256);
  assert.equal(cite.pack.stateRoot, pin.stateRoot);
  const proof = { rates, pin, verify, cite };
  await writeFile(
    path.join(out, 'proof.json'),
    JSON.stringify(proof, null, 2) + '\n'
  );
  console.log(JSON.stringify(proof, null, 2));
} finally {
  await client.close();
  await server.close();
}
