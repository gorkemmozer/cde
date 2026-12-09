import { Alert } from '@mantine/core';

export function ErrorAlert({ error }: { error: unknown }) {
  if (!error) return null;
  const message = error instanceof Error ? error.message : 'Unexpected error';
  return (
    <Alert color="red" variant="light" role="alert">
      {message}
    </Alert>
  );
}
