/*
 * TEST · runs your method on real examples, without Elyra.
 * Run it with: npm test
 * This script calls the wallet‑analysis method with a few example
 * wallet addresses and prints the Markdown report for each.
 */
import { run } from "./method.js";

// Example wallet addresses that have ERC‑20 activity on Ethereum mainnet.
// You can replace them with any other address you want to test.
const examples = [
  "0x33987255079C7Af8Da1c6c95e1dBf6c3d175163d",
  "0x742d35Cc6634C0532925a3b844Bc454e4438f44e", // known large holder
  "0x000000000000000000000000000000000000dead" // burn address (no activity)
];

for (const wallet of examples) {
  console.log(`\n=== Report for wallet ${wallet} ===\n`);
  try {
    const markdown = await run(wallet);
    console.log(markdown);
  } catch (err) {
    console.error(`Error processing ${wallet}:`, err);
  }
}
