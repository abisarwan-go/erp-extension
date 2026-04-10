import { writeFileSync, unlinkSync } from "fs";
import { join } from "path";
import { spawn } from "child_process";

const API_URL = process.env.API_URL || "http://localhost:8001";
const OPENAPI_URL = `${API_URL}/openapi.json`;
const OUTPUT_DIR = join(process.cwd(), "api/generated");

async function fetchOpenAPISchema(): Promise<any> {
  try {
    const response = await fetch(OPENAPI_URL);
    if (!response.ok) {
      throw new Error(`Failed to fetch OpenAPI schema: ${response.statusText}`);
    }
    return await response.json();
  } catch (error) {
    console.error("Error fetching OpenAPI schema:", error);
    throw error;
  }
}

async function generateClient() {
  try {
    console.log(`Fetching OpenAPI schema from ${OPENAPI_URL}...`);
    const schema = await fetchOpenAPISchema();

    // Save schema to a temp file for openapi-ts
    const tempSchemaPath = join(process.cwd(), "openapi-temp.json");
    writeFileSync(tempSchemaPath, JSON.stringify(schema, null, 2));

    console.log("Generating TypeScript client...");

    return new Promise<void>((resolve, reject) => {
      const process = spawn(
        "npx",
        [
          "@hey-api/openapi-ts",
          "--input",
          tempSchemaPath,
          "--output",
          OUTPUT_DIR,
          "--client",
          "@hey-api/client-fetch",
        ],
        {
          stdio: "inherit",
          shell: true,
        }
      );

      process.on("close", (code) => {
        // Clean up temp file
        try {
          unlinkSync(tempSchemaPath);
        } catch (error) {
          // Ignore cleanup errors
        }

        if (code === 0) {
          console.log(`✅ API client generated successfully in ${OUTPUT_DIR}`);
          resolve();
        } else {
          reject(new Error(`openapi-ts exited with code ${code}`));
        }
      });

      process.on("error", (error) => {
        reject(error);
      });
    });
  } catch (error) {
    console.error("Error generating API client:", error);
    process.exit(1);
  }
}

generateClient();
