# Working rules

- Testnet only. Never use mainnet funds. Never print or commit secret keys; throwaway keys live in `.agentgrade/` (ignored).
- Enable the secret scan once per clone: `git config core.hooksPath .githooks`. Never bypass it.
- Every on-chain claim in the README links to a real testnet transaction or contract created for this project.
- Say in the README what is unfinished or mocked. Separate measured numbers from estimates.
- Grade OpenZeppelin's stock policies by name. Refer to other teams' products generically.
- Never post, comment or submit anything on Jose's behalf. Put drafts in `docs/drafts/`.
- Write the failing test first. Run `cargo test` and `npm test` before each commit.
- Policies emit no events and never extend TTLs on the payment path, and their state has a fixed size.
