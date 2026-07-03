const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { exec, spawn } = require('child_process');

let mainWindow;

// Storage Paths
const userDataPath = app.getPath('userData');
const projectsFilePath = path.join(userDataPath, 'elect-build-projects.json');
const cacheDirPath = path.join(userDataPath, 'electron-module-cache');

let activeAppProcess = null;

function loadProjects() {
  try {
    if (fs.existsSync(projectsFilePath)) {
      const data = fs.readFileSync(projectsFilePath, 'utf8');
      return JSON.parse(data);
    }
  } catch (err) {
    console.error('Failed to read projects file:', err);
  }
  return [];
}

function saveProjects(projects) {
  try {
    fs.writeFileSync(projectsFilePath, JSON.stringify(projects, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to save projects file:', err);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 800,
    minWidth: 950,
    minHeight: 650,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile('index.html');
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('get-projects', async () => loadProjects());

ipcMain.handle('save-projects-list', async (event, projects) => {
  saveProjects(projects);
  return { success: true };
});

ipcMain.handle('select-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] });
  return result.filePaths[0] || null;
});

ipcMain.handle('select-icon', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [{ name: 'Icon Files', extensions: ['ico'] }]
  });
  return result.filePaths[0] || null;
});

ipcMain.handle('build-env', async (event, config) => {
  const { outputDir, appName, appDesc, appVersion, appAuthor, targetUrl, iconPath } = config;
  
  const sendProgress = (percent, text) => {
    event.sender.send('build-progress', { percent, text });
  };

  try {
    sendProgress(10, 'Preparing directory...');
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    sendProgress(25, 'Generating package configuration...');
    const cleanName = appName.toLowerCase().replace(/[^a-z0-9-_]/g, '');
    
    const packageJson = {
      name: cleanName || "wrapped-app",
      version: appVersion || "1.0.0",
      description: appDesc || "A modern desktop application built with Elect-Build",
      main: "index.js",
      scripts: { start: "electron ." },
      author: appAuthor || "Developer",
      devDependencies: {
        "electron": "^31.0.0"
      }
    };
    fs.writeFileSync(path.join(outputDir, 'package.json'), JSON.stringify(packageJson, null, 2));

    sendProgress(40, 'Injecting application core with pro features...');
    
    const indexJsContent = `const { app, BrowserWindow, Menu, MenuItem, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow;
const stateFilePath = path.join(app.getPath('userData'), 'window-state.json');

function createMainWindow() {
  let windowState = { width: 1200, height: 800 };
  try {
    if (fs.existsSync(stateFilePath)) windowState = JSON.parse(fs.readFileSync(stateFilePath, 'utf8'));
  } catch (err) {}

  mainWindow = new BrowserWindow({
    width: windowState.width, 
    height: windowState.height,
    x: windowState.x, 
    y: windowState.y,
    autoHideMenuBar: true,
    icon: fs.existsSync(path.join(__dirname, 'icon.ico')) ? path.join(__dirname, 'icon.ico') : undefined,
    webPreferences: { 
      nodeIntegration: false, 
      contextIsolation: true 
    }
  });

  mainWindow.loadURL('${targetUrl}');

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.control || input.meta) {
      if (input.key === '=') { mainWindow.webContents.setZoomLevel(mainWindow.webContents.getZoomLevel() + 0.5); event.preventDefault(); }
      if (input.key === '-') { mainWindow.webContents.setZoomLevel(mainWindow.webContents.getZoomLevel() - 0.5); event.preventDefault(); }
      if (input.key === '0') { mainWindow.webContents.setZoomLevel(0); event.preventDefault(); }
      if (input.key.toLowerCase() === 'r') { mainWindow.webContents.reload(); event.preventDefault(); }
    }
    if (input.key === 'F5') { mainWindow.webContents.reload(); event.preventDefault(); }
  });

  mainWindow.webContents.on('context-menu', (event, params) => {
    const menu = new Menu();
    
    if (params.isEditable) {
      menu.append(new MenuItem({ label: 'Undo', role: 'undo' }));
      menu.append(new MenuItem({ label: 'Redo', role: 'redo' }));
      menu.append(new MenuItem({ type: 'separator' }));
      menu.append(new MenuItem({ label: 'Cut', role: 'cut' }));
      menu.append(new MenuItem({ label: 'Copy', role: 'copy' }));
      menu.append(new MenuItem({ label: 'Paste', role: 'paste' }));
    } else if (params.selectionText) {
      menu.append(new MenuItem({ label: 'Copy', role: 'copy' }));
    } else {
      menu.append(new MenuItem({ label: 'Back', click: () => mainWindow.webContents.goBack(), enabled: mainWindow.webContents.canGoBack() }));
      menu.append(new MenuItem({ label: 'Forward', click: () => mainWindow.webContents.goForward(), enabled: mainWindow.webContents.canGoForward() }));
      menu.append(new MenuItem({ label: 'Reload', click: () => mainWindow.webContents.reload() }));
    }
    menu.append(new MenuItem({ type: 'separator' }));
    menu.append(new MenuItem({ label: 'Inspect Element', click: () => mainWindow.webContents.openDevTools() }));
    menu.popup({ window: mainWindow });
  });

  mainWindow.webContents.session.on('will-download', (event, item, webContents) => {
    const filePath = dialog.showSaveDialogSync(mainWindow, { defaultPath: item.getFilename() });
    if (filePath) item.setSavePath(filePath);
    else item.cancel();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    mainWindow.loadURL(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame) return;
    if (validatedURL.includes('offline.html')) return;
    const offlinePath = path.join(__dirname, 'offline.html');
    if (fs.existsSync(offlinePath)) mainWindow.loadFile(offlinePath);
  });

  mainWindow.on('close', () => {
    try { fs.writeFileSync(stateFilePath, JSON.stringify(mainWindow.getBounds())); } catch (err) {}
  });
}

app.whenReady().then(() => {
  createMainWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createMainWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
`;
    fs.writeFileSync(path.join(outputDir, 'index.js'), indexJsContent);

    sendProgress(45, 'Transferring assets...');
    if (iconPath && fs.existsSync(iconPath)) {
      fs.copyFileSync(iconPath, path.join(outputDir, 'icon.ico'));
    }
    
    let sourceOfflineHtml = path.join(__dirname, 'offline.html');
    if (sourceOfflineHtml.includes('app.asar')) {
      sourceOfflineHtml = sourceOfflineHtml.replace('app.asar', 'app.asar.unpacked');
    }
    
    let offlineContent = '';
    if (fs.existsSync(sourceOfflineHtml)) {
      offlineContent = fs.readFileSync(sourceOfflineHtml, 'utf8');
    } else {
      offlineContent = '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Connection Lost</title><style>body { background: #0f0f12; color: #a5a5b2; font-family: -apple-system, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; margin: 0; text-align: center;} button { background: #dc2626; border: none; color: white; padding: 10px 20px; border-radius: 4px; font-weight: bold; cursor: pointer; margin-top: 15px; } button:hover { background: #b91c1c; }</style></head><body><h2>Connection Lost</h2><p>Unable to reach destination platform.</p><button onclick="window.location.reload()">Retry Connection</button></body></html>';
    }

    offlineContent = offlineContent.replace(/window\.location\.reload\(\)/g, `window.location.href = '${targetUrl}'`);
    fs.writeFileSync(path.join(outputDir, 'offline.html'), offlineContent);

    sendProgress(50, 'Analyzing local module cache...');
    if (!fs.existsSync(cacheDirPath)) {
      fs.mkdirSync(cacheDirPath, { recursive: true });
      fs.writeFileSync(path.join(cacheDirPath, 'package.json'), JSON.stringify({ name: "elect-build-cache" }));
    }

    const cacheNodeModules = path.join(cacheDirPath, 'node_modules');
    const electronBinaryExists = fs.existsSync(path.join(cacheNodeModules, 'electron'));

    if (!electronBinaryExists) {
      sendProgress(60, 'Downloading Electron to global cache... (This takes a moment)');
      
      await new Promise((resolve, reject) => {
        const cmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
        const installProc = spawn(cmd, ['install', 'electron', '--save-dev'], { 
          cwd: cacheDirPath, 
          shell: true 
        });
        
        installProc.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error(`Installation exited with code: ${code}`));
        });
        
        installProc.on('error', (err) => reject(new Error(`Failed to start installer: ${err.message}`)));
      });
    }

    sendProgress(85, 'Copying modules from ultra-fast local cache...');
    const targetNodeModules = path.join(outputDir, 'node_modules');
    
    // FIXED: Temporarily disable ASAR interception to prevent ENOTDIR crashes
    const originalNoAsar = process.noAsar;
    process.noAsar = true;

    try {
      await fs.promises.cp(cacheNodeModules, targetNodeModules, { 
        recursive: true, 
        force: true 
      });
    } finally {
      // Always restore ASAR interception immediately after
      process.noAsar = originalNoAsar;
    }

    sendProgress(100, 'Environment Built Successfully!');
    return { success: true };

  } catch (error) {
    return { success: false, message: error.message };
  }
});

// IPC Handler: Test Run Engine
ipcMain.handle('test-run', async (event, outputDir) => {
  if (!outputDir || !fs.existsSync(path.join(outputDir, 'package.json'))) {
    return { success: false, reason: 'not_built' };
  }
  if (activeAppProcess) return { success: false, reason: 'already_running' };

  return new Promise((resolve) => {
    const cmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    activeAppProcess = spawn(cmd, ['start'], { cwd: outputDir, shell: true });
    
    activeAppProcess.on('close', () => {
      activeAppProcess = null;
      event.sender.send('test-run-stopped');
    });
    resolve({ success: true });
  });
});

ipcMain.handle('stop-test-run', async () => {
  if (activeAppProcess) {
    if (process.platform === 'win32') exec(`taskkill /pid ${activeAppProcess.pid} /T /F`);
    else activeAppProcess.kill();
    activeAppProcess = null;
  }
  return { success: true };
});

ipcMain.handle('create-installer', async (event, outputDir) => {
  if (!outputDir || !fs.existsSync(path.join(outputDir, 'package.json'))) return { success: false, reason: 'not_built' };
  const sendProgress = (percent, text) => event.sender.send('build-progress', { percent, text });

  try {
    sendProgress(10, 'Configuring installer parameters...');
    const packageJsonPath = path.join(outputDir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));

    pkg.build = {
      appId: `com.electbuild.${pkg.name}`,
      productName: pkg.name.charAt(0).toUpperCase() + pkg.name.slice(1),
      directories: { output: "dist" },
      win: { target: "nsis", icon: fs.existsSync(path.join(outputDir, 'icon.ico')) ? "icon.ico" : undefined },
      nsis: { oneClick: false, allowToChangeInstallationDirectory: true, createDesktopShortcut: true }
    };
    
    pkg.scripts["build-exe"] = "electron-builder --win";
    fs.writeFileSync(packageJsonPath, JSON.stringify(pkg, null, 2));

    sendProgress(35, 'Fetching packaging dependencies...');
    await new Promise((resolve, reject) => {
      exec('npm install electron-builder --save-dev', { cwd: outputDir, maxBuffer: 1024 * 1024 * 5 }, (error) => {
        if (error) reject(new Error(`Failed to fetch build tools: ${error.message}`));
        else resolve();
      });
    });

    sendProgress(75, 'Compiling and packaging .exe installer...');
    await new Promise((resolve, reject) => {
      const cmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      const buildProc = spawn(cmd, ['run', 'build-exe'], { cwd: outputDir, shell: true });
      buildProc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`Compilation exited with error code: ${code}`));
      });
      buildProc.on('error', (err) => reject(new Error(`Failed to start builder: ${err.message}`)));
    });

    sendProgress(100, 'Installer Complete! Found in your project "dist" folder.');
    return { success: true };

  } catch (error) {
    return { success: false, message: error.message };
  }
});

ipcMain.handle('show-installer', async (event, outputDir) => {
  if (!outputDir) return { success: false, message: 'Invalid directory.' };
  const distPath = path.join(outputDir, 'dist');
  if (fs.existsSync(distPath)) {
    await shell.openPath(distPath);
    return { success: true };
  } else {
    return { success: false, message: 'Installer directory not found. Please click "Create .exe Installer" first.' };
  }
});