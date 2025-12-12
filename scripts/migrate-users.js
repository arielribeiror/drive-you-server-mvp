const { PrismaClient } = require("@prisma/client");
const { PrismaLibSql } = require("@prisma/adapter-libsql");
const { createClient } = require("@libsql/client");
const fs = require("fs");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const dbUrl =
  "file:///" + path.join(__dirname, "data", "dev.db").replace(/\\/g, "/");

process.env.DATABASE_URL = dbUrl;

const libsql = createClient({
  url: dbUrl.replace("file:///", "file:"),
});

const adapter = new PrismaLibSql(libsql);
const prisma = new PrismaClient({ adapter });
const USERS_FILE = path.join(__dirname, "..", "data", "users.json");

async function main() {
  if (!fs.existsSync(USERS_FILE)) {
    console.log("No users.json found.");
    return;
  }

  const raw = fs.readFileSync(USERS_FILE, "utf8");
  const users = JSON.parse(raw);

  console.log(`Found ${users.length} users to migrate.`);

  for (const u of users) {
    try {
      await prisma.user.upsert({
        where: { email: u.email },
        update: {},
        create: {
          id: u.id,
          email: u.email,
          name: u.name,
          passwordHash: u.passwordHash,
          googleId: u.googleId,
          appleId: u.appleId,
          picture: u.picture,
          resetCode: u.resetCode,
          // Handle resetExpires: convert number to Date if present
          resetExpires: u.resetExpires ? new Date(u.resetExpires) : null,
          createdAt: u.createdAt ? new Date(u.createdAt) : undefined,
        },
      });
      console.log(`Migrated: ${u.email}`);
    } catch (e) {
      console.error(`Failed to migrate ${u.email}:`, e);
    }
  }
}

main()
  .catch((e) => console.error(e))
  .finally(async () => {
    await prisma.$disconnect();
  });
