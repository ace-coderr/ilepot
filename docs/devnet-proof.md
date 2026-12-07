# Devnet proof

Generated 2026-12-07T20:52:56.153Z by `npm run devnet:e2e` against `https://api.devnet.solana.com`
(genesis `EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG`). Every signature below is a real devnet transaction; follow the links to check them.
Devnet SOL and the test token have **no value**. The payer, pot and reference keypairs were generated in memory
for this run and discarded: no private key was written anywhere.

## The plan

* Plan hash (sha-256 of the canonical plan JSON): `5c9ef356c1d16aa9a478b88ac34ebb1fc61afcb12ce89042533b8b5bdc8eca6b`
* Instalment: **0.035053281 SOL** = ₦3,000 at ₦85,584 per SOL
  (CoinGecko snapshot 2026-12-07T10:21:51.342Z), 2 instalments
* Pot address: [`AjSMUut3ZtFL6Ej78yX8E834k3yB6HXCa6KdK2QgrVum`](https://explorer.solana.com/address/AjSMUut3ZtFL6Ej78yX8E834k3yB6HXCa6KdK2QgrVum?cluster=devnet)
* Reference key: [`7gZTbz38nVmgkTNmNK2YDckrq8Ysdf6oouWFvwgNxvJg`](https://explorer.solana.com/address/7gZTbz38nVmgkTNmNK2YDckrq8Ysdf6oouWFvwgNxvJg?cluster=devnet)

## Transactions and what the verifier decided

The verifier fetched every transaction that touched the reference key (`getSignaturesForAddress`) and checked
each one with the same code the Pot page runs.

| Step | Expected | Signature | Verifier result (from the chain) |
|---|---|---|---|
| Throwaway payer funded by hand from faucet.solana.com | ≥ 0.2 devnet SOL | — | balance confirmed |
| Instalment 1, correct amount, pot address, memo and reference | accepted | [`2TTMFfKbcodBt3EN…`](https://explorer.solana.com/tx/2TTMFfKbcodBt3EN5NkndrvWbUFgkWUgXskF8gJP1ZwQZkh274HC78kQ7UMSzvcMF8vq6MukAaoS8JvaP8C5DTxk?cluster=devnet) | accepted as instalment 1 (0.035053281 SOL) |
| Instalment 2, 1,000 lamports short | unmatched: underpaid | [`2uBohBT8pp4LuSzu…`](https://explorer.solana.com/tx/2uBohBT8pp4LuSzuMHjgqBKW3133Gj1m9mtyBQUWsaKNEipKHcLHub65LhVQ7FL5vxmxzGRt7P4bKSgLWwz4VWyK?cluster=devnet) | unmatched: Underpaid: received 0.035052281, the instalment is 0.035053281 (short 0.000001; exact 1000 lamports). |
| Instalment 2 sent to a different address | unmatched: wrong recipient | [`aMxYLwbgxMQnXftB…`](https://explorer.solana.com/tx/aMxYLwbgxMQnXftBkaGZEhjq512NY3n8wR2rnHPfkdsGPVYX45DwN3Ed1XAAER9EJRTc3hnXzha3rs8jaY7w2Bu?cluster=devnet) | unmatched: Wrong recipient: the transfer does not go to the pot address. |
| Create a test SPL mint (6 decimals, no value) and mint 10 units to the payer | confirmed | [`2LreWb5qP88ib7Gw…`](https://explorer.solana.com/tx/2LreWb5qP88ib7GwTrZf3v4frCopgzhkgjSC6Z3zywbytHebFj2r32t7h8kKZhpGmk7DLZLEFd9y1DC4QRGhcAuk?cluster=devnet) | confirmed |
| Instalment 2 paid in the test token instead of SOL | unmatched: wrong asset | [`5cwMPgb8y7exewbW…`](https://explorer.solana.com/tx/5cwMPgb8y7exewbWT4NVERiJbzDA2VzjM1ibWrsbccrBPdWP5atZdmq8vowLPQLkJFfCfVpvMv3z9DsMTXHjHW6w?cluster=devnet) | unmatched: Wrong asset: paid mint 3C5XJYbPTZncHDPtmci7NCanjYAmk9ssBGpoAordoAff, the plan expects SOL. |
| Instalment 2 that fails on-chain (insufficient token balance), sent with preflight skipped | unmatched: failed | [`41H55nJu6nHrhywe…`](https://explorer.solana.com/tx/41H55nJu6nHrhywemeCWKK8Se9S1d5YLsQeA9PajXfxefRJxTVV4kupCVmG964iYB45BSxzMr8bk62rk8ZhFFTDQ?cluster=devnet) | unmatched: Transaction failed on-chain ({"InstructionError":[2,{"Custom":1}]}). |

Verifier summary for the SOL pot: funded instalments **[1]**, 4 unmatched,
5 transactions checked. **As expected.**

## SPL token path

A second pot with a test SPL mint standing in for USDC (devnet has no gold tokens, and devnet USDC comes only from
Circle's faucet), so the token builder (associated token account creation, `TransferChecked`, reference, memo) and
the token side of the verifier run on-chain:

| Step | Signature | Verifier result |
|---|---|---|
| Token instalment 1 of 2.000000 test units | [`hqpkR5fBGY3QoNAg…`](https://explorer.solana.com/tx/hqpkR5fBGY3QoNAgA15YYyoefVn9tDjYRzD1C4YLrCT4LUwWBiNnbYzSSe7UiNqD8tPXYdMDZHdCRzERXUy6xf5?cluster=devnet) | accepted as instalment 1 (2 units) |

**As expected.**

## Cross-cluster and replay checks (same real transactions)

* The 5 devnet transactions verified against a **mainnet** pot spec: 0 accepted,
  5 rejected as "Wrong cluster". **As expected.**
* The same 5 transactions fed to the verifier twice: funded [1],
  5 duplicates ignored. **As expected.**

## Not covered here

* **Devnet USDC.** Circle's devnet USDC mint (`4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`, see
  [devnet-mints.md](devnet-mints.md)) can only be obtained from Circle's faucet, which needs a person. The USDC pot
  uses exactly the token path proven above with a different mint.
* **Wallet signing.** This script signs with an in-memory keypair. In the app the same transaction is signed by a
  Wallet Standard wallet.
