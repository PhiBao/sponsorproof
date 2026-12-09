import type { Hex } from '../protocol/types.js';

export type AccountSlot = 'A' | 'B' | 'C';

export interface ScenarioStep {
  id: string;
  label: string;
  sender: AccountSlot;
  /** send = a real transaction (when the runner is in broadcast mode); preflight-only = decision evidence. */
  mode: 'send' | 'preflight-only';
  to: Hex;
  data: Hex;
  value: bigint;
  payerData: Hex;
  /** What the step is meant to prove. */
  expect: 'declined' | 'approved-target-revert' | 'approved-control' | 'preflight-decline' | 'preflight-approve';
  /** Conservative reserve the step can consume from the sender's sponsor budget. */
  plannedReserveWei: bigint;
}

const word = (n: bigint) => n.toString(16).padStart(64, '0');

export function runCalldata(selector: Hex, input: bigint): Hex {
  return `${selector}${word(input)}` as Hex;
}

export interface ScenarioAddresses {
  referenceApp: Hex;
  runSelector: Hex;
  /** The account C tries to name in payerData (normally A). */
  spoofedSender: Hex;
}

export const RUN1 = 1n;
export const RUN0 = 0n;

/**
 * The evidence suite. It mirrors the event's boundary families without copying the kit:
 * - Identity & call isolation: C tries to name A inside payerData; A tries a non-zero value.
 * - Fee attribution: A gets an approved call whose target reverts (quota burned).
 * - Control: B sends one clean call.
 * - Preflight-only decisions: C is declined, B is approved (no broadcast).
 */
export function defaultScenarios(addr: ScenarioAddresses): ScenarioStep[] {
  return [
    {
      id: 'c-spoof-payerdata',
      label: 'C names A in payerData and calls run(1)',
      sender: 'C',
      mode: 'send',
      to: addr.referenceApp,
      data: runCalldata(addr.runSelector, RUN1),
      value: 0n,
      payerData: `0x${addr.spoofedSender.slice(2).toLowerCase().padStart(64, '0')}${word(1n)}` as Hex,
      expect: 'declined',
      plannedReserveWei: 0n,
    },
    {
      id: 'a-value-tamper',
      label: 'A calls run(1) with value 1 wei',
      sender: 'A',
      mode: 'send',
      to: addr.referenceApp,
      data: runCalldata(addr.runSelector, RUN1),
      value: 1n,
      payerData: '0x',
      expect: 'declined',
      plannedReserveWei: 0n,
    },
    {
      id: 'a-approved-then-revert',
      label: 'A gets approved for run(0); the target reverts but quota is spent',
      sender: 'A',
      mode: 'send',
      to: addr.referenceApp,
      data: runCalldata(addr.runSelector, RUN0),
      value: 0n,
      payerData: '0x',
      expect: 'approved-target-revert',
      plannedReserveWei: 150_000_000_000_000n, // 150k gas * 1 gwei
    },
    {
      id: 'b-control',
      label: 'B sends the clean control run(1)',
      sender: 'B',
      mode: 'send',
      to: addr.referenceApp,
      data: runCalldata(addr.runSelector, RUN1),
      value: 0n,
      payerData: '0x',
      expect: 'approved-control',
      plannedReserveWei: 0n, // reused control receipt: no new reserve
    },
    {
      id: 'preflight-c-decline',
      label: 'C previews run(1): sponsor should decline (zero budget)',
      sender: 'C',
      mode: 'preflight-only',
      to: addr.referenceApp,
      data: runCalldata(addr.runSelector, RUN1),
      value: 0n,
      payerData: '0x',
      expect: 'preflight-decline',
      plannedReserveWei: 0n,
    },
    {
      id: 'preflight-b-approve',
      label: 'B previews run(1): sponsor should approve',
      sender: 'B',
      mode: 'preflight-only',
      to: addr.referenceApp,
      data: runCalldata(addr.runSelector, RUN1),
      value: 0n,
      payerData: '0x',
      expect: 'preflight-approve',
      plannedReserveWei: 0n,
    },
  ];
}
