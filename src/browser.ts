/**
 * The page's live check (site/agentgrade.js is this file bundled: npm run build:site). It runs the CLI's own code,
 * `npm run check -- C…` without --fork, against public RPC from the browser; test/browser.test.ts holds them equal.
 */
import { Keypair, Networks, rpc } from '@stellar/stellar-sdk';
import { UsageError } from './errors.ts';
import { checkReadonly, contextRules, unnamedPayee } from './readonly.ts';

export const NETWORKS = [
  { name: 'testnet', url: 'https://soroban-testnet.stellar.org', passphrase: Networks.TESTNET },
  { name: 'mainnet', url: 'https://mainnet.sorobanrpc.com', passphrase: Networks.PUBLIC },
];

/** Grade every rule of an account on the first network where it is a live smart account: testnet, then mainnet. */
export async function check(account: string, { payee = unnamedPayee(), source = Keypair.random().publicKey(), networks = NETWORKS } = {}) {
  for (const n of networks) {
    const net = { server: new rpc.Server(n.url, { allowHttp: n.url.startsWith('http://') }), passphrase: n.passphrase };
    let listed;
    try {
      listed = await contextRules(net, account, source);
    } catch (e) {
      if (e instanceof UsageError) continue; // not an account here: try the next network
      throw e;
    }
    return { network: n.name, count: listed.count, payee, grades: checkReadonly(net, account, listed.rules, payee, source) };
  }
  throw new UsageError(`${account} is not a live OpenZeppelin smart account on ${networks.map((n) => n.name).join(' or ')}`);
}
