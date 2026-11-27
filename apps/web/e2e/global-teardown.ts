import { teardownStack } from './helpers/stack';

export default function globalTeardown() {
  teardownStack();
}
