export type ClosableServer = {
  close(callback: (error?: Error) => void): void;
};

export type ShutdownDependencies = {
  disconnectDatabase: () => Promise<unknown>;
  disconnectRedis: () => Promise<unknown>;
};

export const closeHttpServer = (server: ClosableServer): Promise<void> =>
  new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });

export const gracefulShutdown = async (
  server: ClosableServer,
  dependencies: ShutdownDependencies,
): Promise<void> => {
  await closeHttpServer(server);
  const results = await Promise.allSettled([
    dependencies.disconnectDatabase(),
    dependencies.disconnectRedis(),
  ]);
  const rejected = results.find((result) => result.status === 'rejected');
  if (rejected?.status === 'rejected') throw rejected.reason;
};
