const { createClient } = require("@libsql/client");
const path = require("path");

const dbPath = path.join(__dirname, "data", "dev.db");
const normalizedPath = dbPath.replace(/\\/g, "/");
const url = "file:" + normalizedPath;

console.log("Testing URL:", url);

try {
  const client = createClient({ url });
  console.log("Client created successfully");
  client
    .execute("SELECT 1")
    .then(() => {
      console.log("Query success");
      process.exit(0);
    })
    .catch((e) => {
      console.error("Query failed:", e);
      process.exit(1);
    });
} catch (e) {
  console.error("Client creation failed:", e);
}
