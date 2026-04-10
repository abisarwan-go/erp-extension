import { spawn } from "child_process";
import { join } from "path";

const API_URL = process.env.API_URL || "http://localhost:8001";
const OPENAPI_URL = `${API_URL}/openapi.json`;
const POLL_INTERVAL = 2000; // Poll every 2 seconds

let lastSchemaHash: string | null = null;
let isGenerating = false;

async function fetchSchemaHash(): Promise<string | null> {
  try {
    const response = await fetch(OPENAPI_URL);
    if (!response.ok) {
      return null;
    }
    const schema = await response.json();
    // Create a simple hash from the schema string
    return JSON.stringify(schema);
  } catch (error) {
    return null;
  }
}

async function generateClient() {
  if (isGenerating) {
    return;
  }

  isGenerating = true;
  console.log("🔄 Schema changed, regenerating API client...");

  const scriptPath = join(process.cwd(), "scripts/generate-api.ts");
  const childProcess = spawn("bun", ["run", scriptPath], {
    stdio: "inherit",
    shell: true,
  });

  childProcess.on("close", (code) => {
    isGenerating = false;
    if (code === 0) {
      console.log("✅ API client regenerated successfully");
    } else {
      console.error(`❌ API client generation failed with code ${code}`);
    }
  });
}

async function watch() {
  console.log(`👀 Watching OpenAPI schema at ${OPENAPI_URL}`);
  console.log("Press Ctrl+C to stop\n");

  // Initial generation
  await generateClient();
  lastSchemaHash = await fetchSchemaHash();

  setInterval(async () => {
    const currentHash = await fetchSchemaHash();

    if (currentHash && currentHash !== lastSchemaHash) {
      lastSchemaHash = currentHash;
      await generateClient();
    }
  }, POLL_INTERVAL);
}

// Handle graceful shutdown
process.on("SIGINT", () => {
  console.log("\n👋 Stopping API watcher...");
  process.exit(0);
});

watch().catch((error) => {
  console.error("Error in watch script:", error);
  process.exit(1);
});
