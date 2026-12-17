import app from './app';
import { env } from './config/env';

app.listen(env.port, () => {
  console.log(`ENGAGE API listening on ${env.port}`);
});
