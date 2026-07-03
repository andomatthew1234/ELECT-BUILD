const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getProjects: () => ipcRenderer.invoke('get-projects'),
  saveProjectsList: (projects) => ipcRenderer.invoke('save-projects-list', projects),
  selectFolder: () => ipcRenderer.invoke('select-folder'),
  selectIcon: () => ipcRenderer.invoke('select-icon'),
  buildEnv: (config) => ipcRenderer.invoke('build-env', config),
  testRun: (outputDir) => ipcRenderer.invoke('test-run', outputDir),
  stopTestRun: () => ipcRenderer.invoke('stop-test-run'),
  createInstaller: (outputDir) => ipcRenderer.invoke('create-installer', outputDir),
  showInstaller: (outputDir) => ipcRenderer.invoke('show-installer', outputDir),
  onTestRunStopped: (callback) => ipcRenderer.on('test-run-stopped', callback),
  onBuildProgress: (callback) => ipcRenderer.on('build-progress', (event, data) => callback(data))
});