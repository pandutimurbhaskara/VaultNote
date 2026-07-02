import type { DB } from '@op-engineering/op-sqlite';

import { migration001Initial } from './001-initial';

export interface Migration {
  /** Monotonically increasing; recorded in schema_migrations. */
  version: number;
  name: string;
  up: (db: DB) => Promise<void>;
}

/** Ordered list; append new migrations, never edit applied ones. */
export const migrations: Migration[] = [migration001Initial];
