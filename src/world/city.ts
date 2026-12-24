// The city arrives in milestone 2. Until then the test ground stands in.

import type { Physics } from '../core/physics';
import { TestGround } from './testGround';

export class City extends TestGround {
  constructor(physics: Physics, progress?: (f: number, msg: string) => void) {
    super(physics);
    progress?.(1, 'Done');
  }
}
