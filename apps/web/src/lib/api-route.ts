import type { z } from 'zod';

type Issue = { path: string; message: string };

// An error a route returns with its status code. A validation error also lists each failing
// input, so a client can show every message beside its field.
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public issues?: Issue[],
  ) {
    super(message);
  }
}

export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) {
    return result.data;
  }
  const issues = result.error.issues.map(({ path, message }) => ({
    path: path.map(String).join('.'),
    message,
  }));
  throw new ApiError(400, issues[0]?.message ?? 'Invalid request.', issues);
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ApiError(400, 'Invalid request body.');
  }
}

export async function readForm(request: Request) {
  try {
    return await request.formData();
  } catch {
    throw new ApiError(400, 'Invalid request body.');
  }
}

export function readQuery(request: Request) {
  return Object.fromEntries(new URL(request.url).searchParams);
}

// Runs a route and returns its result as JSON, or the response it built, such as a PDF.
export async function respond(action: () => Promise<unknown>, status = 200) {
  try {
    const result = await action();
    return result instanceof Response ? result : Response.json(result, { status });
  } catch (error) {
    if (error instanceof ApiError) {
      return Response.json(
        error.issues ? { error: error.message, issues: error.issues } : { error: error.message },
        { status: error.status },
      );
    }
    console.error(error);
    return Response.json({ error: 'The request could not be processed.' }, { status: 500 });
  }
}
