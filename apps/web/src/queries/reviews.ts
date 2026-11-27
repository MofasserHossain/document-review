import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';

import { request } from '@/lib/http';
import type { reviewBody } from '@/lib/schemas';
import { documentKeys } from '@/queries/documents';

// Approves or corrects one extracted value. The documents then refetch, so badges and progress come
// from the server, and the save stays pending until they arrive.
export function useReviewField(fieldId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (review: z.input<typeof reviewBody>) =>
      request(`/api/values/${fieldId}/review`, review),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: documentKeys.all }),
  });
}
