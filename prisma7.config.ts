import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// Prisma ORM 7 reads the datasource URL from this file rather than the schema.
// The application validates DATABASE_URL separately before creating a client.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env['DATABASE_URL'],
  },
});
