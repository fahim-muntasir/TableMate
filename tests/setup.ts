// Tests inject AI SDK mock models. Environment files are loaded only so the
// database integration tests can read DATABASE_URL/TEST_DATABASE_URL locally;
// no test requires a live model provider.
import 'dotenv/config';
