import fs from 'node:fs';
import path from 'node:path';
import { createRpc, type Rpc } from '../../src/chain/rpc.js';
import { ATLANTIC_ADDRESSES, readChallengeBudget, readChallengeConfig } from '../../src/chain/contracts.js';
import { explainTx } from '../../src/attribution/reconcile.js';
import type { Attribution } from '../../src/attribution/reconcile.js';
import { runBoundaries, auditSavedRun, type BoundaryAdapter, type BoundaryRunResult } from '../../src/boundary/run.js';
import { defaultScenarios, type AccountSlot, type ScenarioStep } from '../../src/boundary/scenarios.js';
import { toEvidenceJson, toEvidenceMarkdown } from '../../src/boundary/evidence.js';
import { runPreflight } from '../../src/preflight/preflight.js';
import { signSponsoredTx, addressFromPrivateKey } from '../../src/protocol/tx53.js';
import { hexToBytes } from '../../src/protocol/rlp.js';
import type { Hex } from '../../src/protocol/types.js';
import type { CommandOptions } from './explain.js';

export const EXPLORER = 'https://atlantic.pharosscan.xyz';
const CONTROL_FILE = path.join(process.cwd(), 'evidence', 'b-control.json');
const GWEI = 1_000_000_000n;
const STEP_GAS = 150_000n;

interface Wallet {
  address: Hex;
  privateKey: Uint8Array;
}

function loadWallet(slot: AccountSlot): Wallet {
  const raw = process.env[`PRIVATE_KEY_${slot}`];
  if (!raw) throw new Error(`PRIVATE_KEY_${slot} is not set (source your cohort env file or .env)`);
  const privateKey = hexToBytes(raw);
  return { address: addressFromPrivateKey(privateKey), privateKey };
}

async function waitReceipt(rpc: Rpc, hash: Hex, timeoutMs = 90_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const receipt = await rpc.call<{ status: string } | null>('eth_getTransactionReceipt', [hash]);
    if (receipt) return receipt;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`timeout waiting for receipt ${hash}`);
}

export function makeAdapter(
  rpc: Rpc,
  wallets: Record<AccountSlot, Wallet>,
  challengeConfig: Awaited<ReturnType<typeof readChallengeConfig>>,
): BoundaryAdapter {
  return {
    readBudget: async (slot) => {
      const b = await readChallengeBudget(rpc, ATLANTIC_ADDRESSES.challengeSponsor, wallets[slot].address);
      return { remainingWei: b.remainingWei, granted: b.granted };
    },
    readBalance: async (slot) => BigInt(await rpc.call<string>('eth_getBalance', [wallets[slot].address, 'latest'])),
    preflight: async (step: ScenarioStep) => {
      const r = await runPreflight(
        rpc,
        {
          sender: wallets[step.sender].address,
          payer: ATLANTIC_ADDRESSES.challengeSponsor,
          to: step.to,
          data: step.data,
          value: step.value,
          gasLimit: STEP_GAS,
          maxFeePerGas: GWEI,
        },
        ATLANTIC_ADDRESSES,
        { payerData: step.payerData, challengeConfig },
      );
      return {
        ok: r.summary.ok,
        approved: r.policy?.approved ?? r.willPay ?? false,
        decision: r.policy?.decisionName ?? (r.willPay === null ? 'n/a' : r.willPay ? 'willPay:true' : 'willPay:false'),
        reserveWei: r.policy?.reserveWei ?? null,
        remainingWei: r.policy?.remainingWei ?? null,
        detail: r.body.detail,
      };
    },
    send: async (step: ScenarioStep) => {
      const wallet = wallets[step.sender];
      const before = BigInt(await rpc.call<string>('eth_getBalance', [wallet.address, 'latest']));
      const nonce = BigInt(await rpc.call<string>('eth_getTransactionCount', [wallet.address, 'pending']));
      const signed = signSponsoredTx(
        {
          chainId: 688_689n,
          nonce,
          maxPriorityFeePerGas: 0n,
          maxFeePerGas: GWEI,
          gasLimit: STEP_GAS,
          to: step.to,
          value: step.value,
          data: step.data,
          accessList: [],
          payer: ATLANTIC_ADDRESSES.challengeSponsor,
          payerData: step.payerData,
        },
        wallet.privateKey,
      );
      const txHash = await rpc.call<Hex>('eth_sendRawTransaction', [signed.rawHex]);
      await waitReceipt(rpc, txHash);
      const after = BigInt(await rpc.call<string>('eth_getBalance', [wallet.address, 'latest']));
      const attribution = await explainTx(rpc, txHash, {
        registry: ATLANTIC_ADDRESSES.sponsorRegistry,
        explorerUrl: EXPLORER,
        before: { balanceWei: before },
        after: { balanceWei: after },
      });
      return { txHash, attribution };
    },
    loadControl: async () => {
      if (!fs.existsSync(CONTROL_FILE)) return null;
      const saved = JSON.parse(fs.readFileSync(CONTROL_FILE, 'utf8')) as {
        txHash?: Hex;
        sender?: Hex;
        to?: Hex;
        data?: Hex;
      };
      if (!saved.txHash || !saved.sender || !saved.to || !saved.data) return null;
      return { txHash: saved.txHash, sender: saved.sender, to: saved.to, data: saved.data };
    },
    verifyControl: async (txHash: Hex) =>
      explainTx(rpc, txHash, { registry: ATLANTIC_ADDRESSES.sponsorRegistry, explorerUrl: EXPLORER }),
  };
}

function printRun(run: BoundaryRunResult, opts: CommandOptions): void {
  if (opts.json) {
    console.log(toEvidenceJson(run));
    return;
  }
  console.log(`SponsorProof · Atlantic 688689 · verify (${run.broadcast ? 'broadcast' : 'dry run'})`);
  console.log('');
  for (const s of run.steps) {
    const pf = s.preflight ? `${s.preflight.approved ? 'APPROVE' : 'DECLINE'} (${s.preflight.decision})` : '-';
    console.log(
      `${s.outcome.padEnd(11)} ${s.id.padEnd(24)} ${s.sender}  preflight=${pf.padEnd(34)} ${s.classification ?? ''}${s.reusedControl ? ' [control reused]' : ''}${s.txHash ? ` ${s.txHash}` : ''}${s.error ? ` ERROR: ${s.error}` : ''}`,
    );
  }
  console.log('');
  console.log(`budgets A ${run.budgetsBefore.A} -> ${run.budgetsAfter.A}`);
  console.log(`budgets B ${run.budgetsBefore.B} -> ${run.budgetsAfter.B}`);
  console.log(`budgets C ${run.budgetsBefore.C} -> ${run.budgetsAfter.C}`);
  console.log(`passed=${run.summary.passed} boundaries=${run.summary.onChainBoundaries} controlValid=${run.summary.controlValid}`);
  if (run.summary.errors.length) console.log(`errors:\n  ${run.summary.errors.join('\n  ')}`);
}

export async function verifyCommand(args: string[], opts: CommandOptions): Promise<number> {
  const broadcast = args.includes('--broadcast');
  const checkIdx = args.indexOf('--check');
  const rpc = createRpc({ url: process.env.PHAROS_RPC_URL ?? 'https://atlantic.dplabs-internal.com' });
  await rpc.assertChainId(688_689n);

  if (checkIdx >= 0) {
    const file = args[checkIdx + 1];
    if (!file) {
      console.error('usage: sponsorproof verify --check <evidence.json>');
      return 2;
    }
    if (!fs.existsSync(file)) {
      console.error(`evidence file not found: ${file}`);
      return 2;
    }
    let run: BoundaryRunResult;
    try {
      run = JSON.parse(fs.readFileSync(file, 'utf8')) as BoundaryRunResult;
    } catch {
      console.error(`invalid evidence JSON: ${file}`);
      return 2;
    }
    const receipts: Record<string, { exists: boolean; status: number; type: string }> = {};
    for (const step of run.steps) {
      if (!step.txHash) continue;
      const r = await rpc.call<{ status: string; type: string } | null>('eth_getTransactionReceipt', [step.txHash]);
      receipts[step.txHash] = r
        ? { exists: true, status: Number(BigInt(r.status)), type: String(r.type).toLowerCase() }
        : { exists: false, status: -1, type: '' };
    }
    const audit = auditSavedRun(run, receipts);
    console.log(opts.json ? JSON.stringify(audit, null, 2) : audit.ok ? 'saved run: OK (receipts exist, control valid)' : `saved run: PROBLEMS\n  ${audit.problems.join('\n  ')}`);
    return audit.ok ? 0 : 1;
  }

  const wallets = { A: loadWallet('A'), B: loadWallet('B'), C: loadWallet('C') };
  const config = await readChallengeConfig(rpc, ATLANTIC_ADDRESSES.challengeSponsor);
  const scenarios = defaultScenarios({
    referenceApp: ATLANTIC_ADDRESSES.referenceApp,
    runSelector: config.allowedSelector,
    spoofedSender: wallets.A.address,
  });
  const adapter = makeAdapter(rpc, wallets, config);
  const run = await runBoundaries({
    scenarios,
    adapter,
    broadcast,
    explorerUrl: EXPLORER,
    accounts: { A: wallets.A.address, B: wallets.B.address, C: wallets.C.address },
  });
  printRun(run, opts);

  if (broadcast) {
    const dir = path.join(process.cwd(), 'evidence');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = run.runAt.replace(/[:.]/g, '-');
    const jsonFile = path.join(dir, `boundary-run-${stamp}.json`);
    fs.writeFileSync(jsonFile, toEvidenceJson(run));
    fs.writeFileSync(path.join(dir, `boundary-run-${stamp}.md`), toEvidenceMarkdown(run));
    console.log(`\nwrote ${jsonFile}`);
    const budgets = { A: run.budgetsBefore.A, B: run.budgetsBefore.B, C: run.budgetsBefore.C };
    fs.writeFileSync(
      path.join(dir, 'quota-snapshots.json'),
      JSON.stringify({ runAt: run.runAt, budgetsBefore: budgets, budgetsAfter: run.budgetsAfter, accounts: run.accounts }, null, 2),
    );
  }
  return run.summary.passed ? 0 : 1;
}
