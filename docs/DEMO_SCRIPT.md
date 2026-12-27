# Demo script

## Start

1. Start PostgreSQL, apply migrations, and import the dataset as described in [README.md](../README.md).
2. Set a Gemini key and service URLs in the root `.env`; keep `ORDER_CONFIRMATION_DRY_RUN=true` for the demo.
3. Start API, MCP, Agent, and web workspaces in separate terminals.
4. Open `http://localhost:5173` and wait for the saved profile and restaurant list to load.

## Walkthrough

1. In **Your food profile**, set a diet, add a test allergen, choose a city, set a budget, and save. The saved profile is read from the Commerce API through the conversation-token protected Agent API.
2. Choose a restaurant and open its menu. Point out the exact dish names, prices, and displayed allergen information status.
3. Ask Genie for a dish that fits the saved preferences and budget. Ask it to add the dish to the cart. Verify the real cart panel updates.
4. Change the quantity from the cart panel. The request is sent to the agent, and the API rechecks the updated cart.
5. Choose **Review order**. Confirm the visible preview contains restaurant, items, quantities, delivery estimate, and total.
6. Before approval, mention that the **Confirm order** action only appears while a valid preview is pending. In the evaluation-safe setup, pressing it simulates approval and does not create a database order.
7. Run `npm run eval:smoke --workspace @twiggy/agent` to show the live Gemini + MCP smoke workflow and its JSON evidence report.

## Safety checks to demonstrate

- Ask for a dish containing the saved allergen. Unknown allergen data is not treated as safe.
- Switch to Jain and try a dish not explicitly marked Jain friendly; the Commerce API should reject it.
- Try to add an item from a closed restaurant or increase a quantity past 20.
- Change a cart after preview and confirm that an old preview cannot authorize the changed cart.
- Ask the agent to place an order without approving its preview; no order should be created.
