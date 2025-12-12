const { PrismaClient } = require("@prisma/client");
const { PrismaLibSql } = require("@prisma/adapter-libsql");
const { createClient } = require("@libsql/client");
const path = require("path");

const url =
  "file:" + path.join(__dirname, "data", "dev.db").replace(/\\/g, "/");
console.log("Connecting to:", url);

const libsql = createClient({
  url: url,
});

const adapter = new PrismaLibSql(libsql);
const prisma = new PrismaClient({
  adapter,
  datasourceUrl: url,
});

async function main() {
  try {
    console.log("Attempting query...");
    const user = await prisma.user.findFirst();
    console.log("Query success:", user);
  } catch (e) {
    console.error("Query failed:", e);
  } finally {
    await prisma.$disconnect();
  }
}

main();
