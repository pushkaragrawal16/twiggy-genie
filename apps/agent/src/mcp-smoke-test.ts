
import { createMcpClient } from "./mcp-client.js";

async function main() {
  const client = await createMcpClient("profile-test-user");

  try {
    console.log("\nConnected to Twiggy MCP Server!");

    // Test 1: Read existing profile.
    console.log("\nTEST 1: Read initial profile");

    const initial = await client.callTool({
      name: "get_user_profile",
      arguments: {},
    });

    console.log(JSON.stringify(initial.content, null, 2));

    if (initial.isError) {
      throw new Error("Initial profile retrieval failed");
    }

    // Test 2: Update profile.
    console.log("\nTEST 2: Update profile");

    const update = await client.callTool({
      name: "update_user_profile",
      arguments: {
        diet: "vegan",
        allergens: ["peanut", "soy"],
        city: "Mumbai",
        defaultBudget: 800,
      },
    });

    console.log(JSON.stringify(update.content, null, 2));

    if (update.isError) {
      throw new Error("Profile update failed");
    }

    // Test 3: Read updated profile.
    console.log("\nTEST 3: Verify persistence");

    const updated = await client.callTool({
      name: "get_user_profile",
      arguments: {},
    });

    console.log(JSON.stringify(updated.content, null, 2));

    if (updated.isError) {
      throw new Error("Updated profile retrieval failed");
    }

    console.log("\nProfile MCP integration test completed.");
  } finally {
    await client.close();
  }
}

main().catch((error) => {
  console.error("MCP profile test failed:", error);
  process.exitCode = 1;
});
