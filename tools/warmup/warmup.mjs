// Warmup for the Build Gasless on Pharos challenge.
// Step 1 of the challenge brief: check activation, send one valid sponsored tx
// through the permissionless FaucetSponsor, send one intentionally rejected
// request, and compare outcomes, receipts and balances.
//
// Usage: node tools/warmup/warmup.mjs <snapshot|valid|rejected|report>
// Reads keys from cohort_75.env (gitignored). NEVER prints key material.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { signSponsoredTx, bytesToHex, hexToBytes, decodeSponsoredTx, recoverSender, encodePaymentContext } from './tx53.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ART = path.join(ROOT, 'warmup-artifacts');
const RPC = process.env.PHAROS_RPC ?? 'https://atlantic.dplabs-internal.com';
const WARM = '0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356';
const REGISTRY = '0x6971878d08a820dcd2ac83a879752788ade4f6c5';
const GWEI = 1_000_000_000n;

function loadEnv(file) {
  const out = {};
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}
const env = loadEnv(path.join(ROOT, 'cohort_75.env'));
const ACCOUNT = process.env.WARMUP_ACCOUNT ?? 'A';
const privateKey = hexToBytes(env[`PRIVATE_KEY_${ACCOUNT}`]);
const pub = secp256k1.getPublicKey(privateKey, false);
const address = bytesToHex(keccak_256(pub.subarray(1)).subarray(12));

let rpcId = 0;
async function rpc(method, params = []) {
  const res = await fetch(RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
  });
  const json = await res.json();
  if (json.error) {
    const e = new Error(json.error.message ?? 'rpc error');
    e.rpcError = json.error;
    throw e;
  }
  return json.result;
}
const pad32 = (addr) => '0x' + addr.slice(2).toLowerCase().padStart(64, '0');
const toHex = (n) => '0x' + BigInt(n).toString(16);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitReceipt(hash, timeoutMs = 90_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const r = await rpc('eth_getTransactionReceipt', [hash]);
    if (r) return r;
    await sleep(2000);
  }
  throw new Error(`timeout waiting for receipt ${hash}`);
}

async function snapshot(label) {
  const block = await rpc('eth_getBlockByNumber', ['latest', false]);
  const [balance, nonce, proof, allowance, locked, maxGasPrice] = await Promise.all([
    rpc('eth_getBalance', [address, 'latest']),
    rpc('eth_getTransactionCount', [address, 'latest']),
    rpc('eth_getProof', [address, [], 'latest']),
    rpc('eth_call', [{ to: WARM, data: '0xbfd2385e' + pad32(address).slice(2) }, 'latest']),
    rpc('eth_call', [{ to: REGISTRY, data: '0x59355736' + pad32(WARM).slice(2) }, 'latest']),
    rpc('eth_call', [{ to: REGISTRY, data: '0xf96f3820' + pad32(WARM).slice(2) }, 'latest']),
  ]);
  const snap = {
    label,
    at: new Date().toISOString(),
    rpc: RPC,
    blockNumber: Number(BigInt(block.number)),
    baseFeePerGas: BigInt(block.baseFeePerGas).toString(),
    blockGasLimit: BigInt(block.gasLimit).toString(),
    account: { name: ACCOUNT, address, balance: BigInt(balance).toString(), nonce: Number(BigInt(nonce)), isExist: proof.isExist },
    warmSponsor: {
      address: WARM,
      allowancePacked: allowance,
      allowance: BigInt(allowance).toString(),
      vaultLocked: BigInt(locked).toString(),
      vaultMaxGasPrice: BigInt(maxGasPrice).toString(),
    },
  };
  fs.mkdirSync(ART, { recursive: true });
  fs.writeFileSync(path.join(ART, `snapshot-${label}.json`), JSON.stringify(snap, null, 2));
  console.log(JSON.stringify(snap, null, 2));
  return snap;
}

async function sendValid(gasLimit = 100_000n, kind = 'valid') {
  const nonce = Number(BigInt(await rpc('eth_getTransactionCount', [address, 'latest'])));
  const baseFee = BigInt((await rpc('eth_getBlockByNumber', ['latest', false])).baseFeePerGas);
  const tx = {
    chainId: 688689, nonce, maxPriorityFeePerGas: 0n, maxFeePerGas: baseFee,
    gasLimit, to: address, value: 0n, data: '0x', accessList: [],
    payer: WARM, payerData: '0x',
  };
  const signed = signSponsoredTx(tx, privateKey);
  const out = { kind, at: new Date().toISOString(), tx: serializeTx(tx), sender: address, recovered: recoverSender(decodeSponsoredTx(signed.raw)) };
  try {
    out.willPaySimulation = await simulateWillPay(tx);
  } catch (e) {
    out.willPaySimulation = { error: e.rpcError ?? { message: e.message } };
  }
  try {
    const hash = await rpc('eth_sendRawTransaction', [signed.rawHex]);
    out.broadcasted = hash;
    const receipt = await waitReceipt(hash);
    out.receipt = pickReceipt(receipt);
    out.minedTx = pickTx(await rpc('eth_getTransactionByHash', [hash]));
    out.post = await accountState();
  } catch (e) {
    out.error = e.rpcError ?? { message: e.message };
    out.post = await accountState();
  }
  save(kind, out);
  console.log(JSON.stringify(out, null, 2));
}

async function sendRejected() {
  const nonce = Number(BigInt(await rpc('eth_getTransactionCount', [address, 'latest'])));
  const baseFee = BigInt((await rpc('eth_getBlockByNumber', ['latest', false])).baseFeePerGas);
  // Reservation = gasLimit * maxFeePerGas exceeds the remaining faucet allowance,
  // so the sponsor's willPay should reject this request.
  const tx = {
    chainId: 688689, nonce, maxPriorityFeePerGas: 0n, maxFeePerGas: baseFee,
    gasLimit: 15_000_000n, to: address, value: 0n, data: '0x', accessList: [],
    payer: WARM, payerData: '0x',
  };
  const signed = signSponsoredTx(tx, privateKey);
  const out = { kind: 'rejected', at: new Date().toISOString(), tx: serializeTx(tx), sender: address, recovered: recoverSender(decodeSponsoredTx(signed.raw)) };
  // Predict willPay first via eth_call with the exact PaymentContext.
  try {
    out.willPaySimulation = await simulateWillPay(tx);
  } catch (e) {
    out.willPaySimulation = { error: e.rpcError ?? { message: e.message } };
  }
  try {
    const hash = await rpc('eth_sendRawTransaction', [signed.rawHex]);
    out.broadcasted = hash;
    try {
      const receipt = await waitReceipt(hash, 45_000);
      out.receipt = pickReceipt(receipt);
      out.minedTx = pickTx(await rpc('eth_getTransactionByHash', [hash]));
    } catch (e) {
      out.receiptError = e.message;
    }
  } catch (e) {
    out.error = e.rpcError ?? { message: e.message };
  }
  out.post = await accountState();
  save('rejected', out);
  console.log(JSON.stringify(out, null, 2));
}

async function accountState() {
  const [balance, nonce, allowance] = await Promise.all([
    rpc('eth_getBalance', [address, 'latest']),
    rpc('eth_getTransactionCount', [address, 'latest']),
    rpc('eth_call', [{ to: WARM, data: '0xbfd2385e' + pad32(address).slice(2) }, 'latest']),
  ]);
  return { balance: BigInt(balance).toString(), nonce: Number(BigInt(nonce)), warmAllowancePacked: allowance, warmAllowance: BigInt(allowance).toString() };
}

async function simulateWillPay(tx) {
  const data = encodePaymentContext({
    chainId: tx.chainId, sender: address, nonce: tx.nonce, gasLimit: tx.gasLimit,
    maxFeePerGas: tx.maxFeePerGas, maxPriorityFeePerGas: tx.maxPriorityFeePerGas,
    calls: [{ to: tx.to, value: tx.value, data: tx.data }], payerData: tx.payerData,
  });
  const res = await rpc('eth_call', [{ from: address, to: WARM, data }, 'latest']);
  return { calldata: data, result: res };
}

function serializeTx(tx) {
  return Object.fromEntries(Object.entries(tx).map(([k, v]) => [k, typeof v === 'bigint' ? v.toString() : v]));
}
function pickReceipt(r) {
  return {
    transactionHash: r.transactionHash, blockNumber: Number(BigInt(r.blockNumber)), type: r.type,
    status: r.status, from: r.from, to: r.to, gasUsed: BigInt(r.gasUsed).toString(),
    effectiveGasPrice: BigInt(r.effectiveGasPrice).toString(),
    payer: r.payer ?? null, logs: (r.logs ?? []).length,
  };
}
function pickTx(t) {
  return {
    hash: t.hash, type: t.type, from: t.from, to: t.to, nonce: Number(BigInt(t.nonce)),
    gas: BigInt(t.gas).toString(), maxFeePerGas: t.maxFeePerGas ? BigInt(t.maxFeePerGas).toString() : null,
    maxPriorityFeePerGas: t.maxPriorityFeePerGas ? BigInt(t.maxPriorityFeePerGas).toString() : null,
    payer: t.payer ?? null, blockNumber: t.blockNumber ? Number(BigInt(t.blockNumber)) : null,
  };
}
function save(kind, obj) {
  fs.mkdirSync(ART, { recursive: true });
  fs.writeFileSync(path.join(ART, `${kind}.json`), JSON.stringify(obj, null, 2));
}

const cmd = process.argv[2];
if (cmd === 'snapshot') await snapshot('before');
else if (cmd === 'valid') await sendValid();
else if (cmd === 'probe') await sendValid(BigInt(process.argv[3] ?? '5000000'), `probe-${process.argv[3] ?? '5000000'}`);
else if (cmd === 'rejected') await sendRejected();
else if (cmd === 'report') {
  console.log('report: assemble from warmup-artifacts/*.json (written manually into WARMUP.md)');
} else {
  console.error('usage: warmup.mjs <snapshot|valid|rejected|report>');
  process.exit(1);
}
