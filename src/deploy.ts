import { readFileSync } from 'node:fs';
import { Address, Contract, type Keypair, Operation, xdr } from '@stellar/stellar-sdk';
import { server, submit } from './chain.ts';

interface Code { wasm: string; hash: string; id?: string }
const deployed = JSON.parse(readFileSync(new URL('../deployments.json', import.meta.url), 'utf8'));
const contracts: Record<'account' | 'verifier' | 'mlDsaVerifier' | 'payeeCap' | 'ozSpendingLimit' | 'ozRecipientGuard', Code> = deployed.contracts;
export const XLM_SAC: string = deployed.xlm;
/** Circle's testnet USDC: the classic asset and its Stellar Asset Contract, the x402 package's testnet default. */
export const USDC: { sac: string; code: string; issuer: string } = deployed.usdc;

const codeKey = (hash: string) => xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hash, 'hex') }));

/**
 * The contracts in deployments.json, uploading or deploying from wasm/ whatever testnet no longer has (after a testnet
 * reset, for example). Entries that are only archived need nothing here: simulation restores them on use.
 */
export async function ensureDeployed(payer: Keypair) {
  const codes = Object.values(contracts);
  const instances = codes.filter((c) => c.id);
  const { entries } = await server.getLedgerEntries(...codes.map((c) => codeKey(c.hash)), ...instances.map((c) => new Contract(c.id!).getFootprint()));
  const present = new Set(entries.map((e) => e.key.toXDR('base64')));

  for (const c of codes.filter((c) => !present.has(codeKey(c.hash).toXDR('base64')))) {
    console.log(`  uploading ${c.wasm}: testnet doesn't have it`);
    await submit(payer, Operation.uploadContractWasm({ wasm: readFileSync(new URL(`../wasm/${c.wasm}`, import.meta.url)) }));
  }
  const id = async (c: Code) => {
    if (c.id && present.has(new Contract(c.id).getFootprint().toXDR('base64'))) return c.id;
    const { returnValue } = await submit(payer, Operation.createCustomContract({ address: new Address(payer.publicKey()), wasmHash: Buffer.from(c.hash, 'hex') }));
    const fresh = Address.fromScVal(returnValue!).toString();
    console.log(`  deployed ${c.wasm} as ${fresh}${c.id ? `: testnet no longer has ${c.id}` : ''}`);
    return fresh;
  };
  return { accountWasmHash: contracts.account.hash, verifier: await id(contracts.verifier), mlDsaVerifier: await id(contracts.mlDsaVerifier), payeeCap: await id(contracts.payeeCap), ozSpendingLimit: await id(contracts.ozSpendingLimit), ozRecipientGuard: await id(contracts.ozRecipientGuard) };
}
