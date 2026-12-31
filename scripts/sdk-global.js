// npm run build:site points @stellar/stellar-sdk here: the page loads the SDK once (site/vendor/stellar-sdk.min.js,
// the same 17.5.0 as package-lock.json) as the global StellarSdk, so the bundle carries only agentgrade's code.
export const { Account, Address, Asset, BASE_FEE, Contract, Keypair, nativeToScVal, Networks, rpc, scValToNative, StrKey, TransactionBuilder, xdr } = globalThis.StellarSdk;
