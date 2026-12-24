<p align="center">
  <a href="https://arkseal.xyz"><img src="web/public/og.png" alt="Arkseal. Hold your crypto under a post-quantum key." width="100%"></a>
</p>

<p align="center">
  <b>Check your wallet · Hold crypto under an ML-DSA key · Seal documents with a date</b>
</p>

<p align="center">
  <a href="https://arkseal.xyz">Website</a> ·
  <a href="https://arkseal.xyz/check">Wallet check</a> ·
  <a href="https://arkseal.xyz/vault">Vault</a> ·
  <a href="https://arkseal.xyz/seal">Seals</a> ·
  <a href="https://arkseal.xyz/limits">Limits</a> ·
  <a href="https://x.com/arksealapp">@arksealapp</a>
</p>

<p align="center">
  <img alt="Robinhood Chain" src="https://img.shields.io/badge/network-Robinhood%20Chain-0b0b0b?style=flat-square">
  <img alt="ML-DSA-44, FIPS 204" src="https://img.shields.io/badge/signature-ML--DSA--44%20(FIPS%20204)-0b0b0b?style=flat-square">
  <img alt="Solidity 0.8.30" src="https://img.shields.io/badge/contracts-Solidity%200.8.30-0b0b0b?style=flat-square&logo=solidity">
  <img alt="Unaudited" src="https://img.shields.io/badge/audit-none%20yet-a3231a?style=flat-square">
</p>

---

**Arkseal keeps ETH and tokens in a vault that your wallet key cannot open.** Every withdrawal needs a
signature from a post-quantum key (ML-DSA-44, the FIPS 204 standard), and a contract on Robinhood Chain
checks it. Your wallet only sends the transaction and pays the network fee.

Why it matters: a wallet address is a hash, but the first transaction it signs puts the public key on the
chain for good. A large enough quantum computer could work out the private key from that. No such computer is
known today.

> [!WARNING]
> Arkseal is experimental and has not been audited. A vault accepts 0.01 ETH at most. Deposit only what you
> can afford to lose.

## What it does

| | |
|---|---|
| **[Wallet check](https://arkseal.xyz/check)** | Reads 7 chains to see whether an address has already shown its public key. No wallet connection, and the address is not saved. |
| **[Vault](https://arkseal.xyz/vault)** | Holds ETH and ERC-20 tokens under an ML-DSA key. Move assets in from your wallet one by one, and see the vault's full history. |
| **Backup key** | Takes over a vault after a waiting period of 2 to 90 days. The main key can cancel until then. |
| **[Document seals](https://arkseal.xyz/seal)** | Records a file's SHA-256 fingerprint on the chain with your signature and the time. The file never leaves your device. Each seal has a public page. |
| **[Signed messages](https://arkseal.xyz/message)** | Signs text with your ML-DSA key and lets anyone check it. No wallet, fee or transaction. |

## How a withdrawal works

```mermaid
flowchart LR
    K["Your key file<br/><sub>opened in the browser with your password</sub>"] -- "ML-DSA signature" --> W["Any wallet<br/><sub>sends it and pays the fee</sub>"]
    W --> V["Your vault<br/><sub>contract on Robinhood Chain</sub>"]
    V -- "is this signature valid?" --> M["ML-DSA-44 verifier<br/><sub>on-chain</sub>"]
    V -- "yes" --> R["Recipient"]
```

1. **Your key stays with you.** It is made in the browser and saved as an encrypted file. An open key lives in
   memory only and locks after 15 minutes.
2. **The signature covers everything.** Asset, recipient, amount, vault, chain, a counter and a deadline. A
   signature cannot be reused or changed into another withdrawal.
3. **The contract decides.** It has no owner, admin, pause, fee or upgrade. A valid signature is the only way to
   move what the vault holds.

### What Arkseal does and does not protect

| | |
|---|---|
| Someone has your wallet key | **They cannot open the vault.** It only pays fees |
| Someone has your key file and its password | **They can withdraw at once.** The waiting period only covers the backup key |
| You lose the key file, with a backup key set | The backup key takes over after the waiting period |
| You lose the key file, without a backup key | **The contents are locked forever.** Nobody can reset it |
| Robinhood Chain, its bridge or a token contract breaks | Not covered. They still use older cryptography |
| Token amounts and NFTs | Tokens cannot be capped by the contract. NFTs are not supported |

A seal proves that the holder of a key signed a fingerprint no later than the recorded time. It does not prove who
that person is or that the document is true. The full list is on [arkseal.xyz/limits](https://arkseal.xyz/limits).

## Contracts

Live on Robinhood Chain (chain ID 4663):

| Contract | Address |
|---|---|
| Vault factory | [`0x38E4A4291772AFE16fF584b5BB1CF9438c7160da`](https://robinhoodchain.blockscout.com/address/0x38E4A4291772AFE16fF584b5BB1CF9438c7160da) |
| Seals | [`0xBA9A4984c086d7E999aD00Df3e743ede879fE1ca`](https://robinhoodchain.blockscout.com/address/0xBA9A4984c086d7E999aD00Df3e743ede879fE1ca) |
| Key registry (existing contract) | [`0x6985bF95a702CDc20e4D0C56cafA55d6B907D557`](https://robinhoodchain.blockscout.com/address/0x6985bF95a702CDc20e4D0C56cafA55d6B907D557) |
| ML-DSA-44 verifier (existing contract) | [`0x24D4bCd682dc47b081Cfe49281B7E6E6b5A53FD7`](https://robinhoodchain.blockscout.com/address/0x24D4bCd682dc47b081Cfe49281B7E6E6b5A53FD7) |

Do not send funds to these addresses. Deposits go to your own vault, which the factory creates for you.

The deployment record, with code hashes and transactions, is in
[`web/public/deployments/4663.json`](web/public/deployments/4663.json). To compare a hash yourself:

```sh
cast codehash 0x38E4A4291772AFE16fF584b5BB1CF9438c7160da --rpc-url https://rpc.mainnet.chain.robinhood.com
# 0xe6e86d4b6add392aa4e90faaa9440a28ed823f4fe0c74341383879774b728e0c
```

## Repository

```
contracts/
  src/ArksealVault.sol          the vault: withdrawals, backup key, recovery, key change
  src/ArksealVaultFactory.sol   creates vaults and lists them by key
  src/ArksealSeals.sol          dated document seals
  src/ArksealAuth.sol           the message format that gets signed
  src/vendor/                   ML-DSA-44 verifier by Fireblocks
core/
  src/crypto/                   keys, signatures and encrypted key files
  src/auth.ts                   the same message format in TypeScript
  src/exposure.ts               the wallet check
  src/seal.ts, message.ts       seals and signed messages
web/
  src/                          the app (React 19, Vite, viem)
  server/site.mjs               serves the built app, sends the content security policy, admin page for public links
  scripts/                      local network, browser tests, deployment
```

## Build and run

Requirements: Node.js 24+ and [Foundry](https://getfoundry.sh). The browser tests also need Chrome.

```sh
git clone https://github.com/arksealapp/arkseal-app && cd arkseal-app

cd contracts && forge build src dev && forge test    # contracts
cd ../core && npm install && npm test                # library
cd ../web && npm install && npm run local            # app on a private test network, http://127.0.0.1:5174
```

**Check a wallet from the terminal** (read only):

```sh
cd core && npm run check -- 0xYourAddress
```

**Test the whole app** in Chrome with real transactions on a private network:

```sh
cd web && npm run test:e2e && npm run test:admin
```

**Host it yourself:** run `npm run build` in `web/`, copy `server/.env.example` to `server/.env` and fill it in, then
`npm run site`.

## Security

Arkseal will never ask for your key file, its password or your seed phrase. The only website is
[arkseal.xyz](https://arkseal.xyz) and the only X account is [@arksealapp](https://x.com/arksealapp).

Found a security issue? Please message [@arksealapp](https://x.com/arksealapp) privately instead of opening a public
issue.

## License

The Arkseal contracts are marked MIT in their source files. Third-party code keeps its own license:

- Key code and key registry from Qyron Post-Quantum: MIT ([contracts](contracts/LICENSE-qyron), [core](core/src/crypto/LICENSE))
- ML-DSA-44 verifier from Fireblocks: [MIT](contracts/src/vendor/fireblocks-mldsa/LICENSE)
- TeX Gyre Adventor font: [GUST Font License](web/public/fonts/GUST-FONT-LICENSE.txt). Geist Mono: OFL
- Globe map: Natural Earth, public domain
