import { serve } from './slow-jobs';

serve(self as unknown as Parameters<typeof serve>[0]);
