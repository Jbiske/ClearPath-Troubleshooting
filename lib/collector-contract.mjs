import path from 'node:path';

export const PROTOCOL_VERSION = 1;
export const COLLECTOR_FILENAME = 'EventTrail.Collector.exe';
export const PERFORMANCE_FILENAME = 'EventTrail.Performance.exe';
export const COLLECTOR_FILES = Object.freeze([
  COLLECTOR_FILENAME, PERFORMANCE_FILENAME, PERFORMANCE_FILENAME + '.config'
]);

// Packaged helpers are external to app.asar. Never search PATH or a user-selected directory.
export function collectorPaths(root, resourcesPath) {
  const directory = resourcesPath === undefined
    ? path.join(root, 'artifacts', 'collector', 'win-x64')
    : path.join(resourcesPath, 'collector');
  return {
    directory,
    investigation: path.join(directory, COLLECTOR_FILENAME),
    performance: path.join(directory, PERFORMANCE_FILENAME)
  };
}
