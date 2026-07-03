// Dom Selectors
const btnNewProject = document.getElementById('btnNewProject');
const projectListContainer = document.getElementById('projectListContainer');
const emptyStateView = document.getElementById('emptyStateView');
const workspaceView = document.getElementById('workspaceView');

const btnBrowseFolder = document.getElementById('btnBrowseFolder');
const btnBrowseIcon = document.getElementById('btnBrowseIcon');
const btnBuild = document.getElementById('btnBuild');
const btnTestRun = document.getElementById('btnTestRun');
const btnCreateExe = document.getElementById('btnCreateExe');
const btnShowInstaller = document.getElementById('btnShowInstaller');

const targetUrlInput = document.getElementById('targetUrl');
const appNameInput = document.getElementById('appName');
const appVersionInput = document.getElementById('appVersion');
const appDescInput = document.getElementById('appDesc');
const appAuthorInput = document.getElementById('appAuthor');
const iconPathInput = document.getElementById('iconPath');
const outputDirInput = document.getElementById('outputDir');

const progressArea = document.getElementById('progressArea');
const progressText = document.getElementById('progressText');
const progressBar = document.getElementById('progressBar');

// State Engine management
let projects = [];
let activeProjectId = null;
let isRunning = false;
let isBuilding = false;

// IPC Listening Handlers
window.electronAPI.onBuildProgress((data) => {
  progressArea.style.display = 'block';
  progressText.textContent = data.text;
  progressText.style.color = 'var(--text-muted)';
  progressBar.style.width = `${data.percent}%`;
  
  if (data.percent >= 100) {
    setTimeout(() => {
      progressArea.style.display = 'none';
      isBuilding = false;
      btnBuild.disabled = false;
      btnCreateExe.disabled = false;
    }, 3500);
  }
});

window.electronAPI.onTestRunStopped(() => {
  isRunning = false;
  btnTestRun.innerHTML = 'Test Run';
  btnTestRun.classList.remove('btn-stop');
});

async function init() {
  try {
    projects = await window.electronAPI.getProjects() || [];
    renderProjectList();
  } catch (err) {
    console.error('Initialization failed:', err);
  }
}

function renderProjectList() {
  projectListContainer.innerHTML = '';
  
  projects.forEach((proj) => {
    const div = document.createElement('div');
    div.className = `project-item ${proj.id === activeProjectId ? 'active' : ''}`;
    div.onclick = () => selectProject(proj.id);

    const nameSpan = document.createElement('span');
    nameSpan.className = 'project-name';
    nameSpan.textContent = proj.appName || 'Unnamed Project';

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-delete';
    delBtn.textContent = '✕';
    delBtn.onclick = (e) => {
      e.stopPropagation();
      deleteProject(proj.id);
    };

    div.appendChild(nameSpan);
    div.appendChild(delBtn);
    projectListContainer.appendChild(div);
  });
}

async function syncToStorage() {
  try {
    await window.electronAPI.saveProjectsList(projects);
  } catch (err) {
    console.error('Failed to sync to storage:', err);
  }
}

btnNewProject.addEventListener('click', async () => {
  const newProj = {
    id: 'proj_' + Date.now(),
    appName: 'New Project',
    targetUrl: 'https://',
    appVersion: '1.0.0',
    appDesc: '',
    appAuthor: '',
    iconPath: '',
    outputDir: ''
  };

  projects.push(newProj);
  await syncToStorage();
  renderProjectList();
  selectProject(newProj.id);
});

async function selectProject(id) {
  if (isRunning) {
    await window.electronAPI.stopTestRun();
    isRunning = false;
    btnTestRun.innerHTML = 'Test Run';
    btnTestRun.classList.remove('btn-stop');
  }

  activeProjectId = id;
  const project = projects.find(p => p.id === id);

  if (!project) {
    activeProjectId = null;
    workspaceView.classList.remove('active');
    emptyStateView.style.display = 'flex';
    return;
  }

  appNameInput.value = project.appName || '';
  targetUrlInput.value = project.targetUrl || '';
  appVersionInput.value = project.appVersion || '1.0.0';
  appDescInput.value = project.appDesc || '';
  appAuthorInput.value = project.appAuthor || '';
  iconPathInput.value = project.iconPath || '';
  outputDirInput.value = project.outputDir || '';

  progressArea.style.display = 'none';
  progressBar.style.width = '0%';

  emptyStateView.style.display = 'none';
  workspaceView.classList.add('active');
  renderProjectList();
}

async function deleteProject(id) {
  projects = projects.filter(p => p.id !== id);
  await syncToStorage();
  
  if (activeProjectId === id) {
    activeProjectId = null;
    workspaceView.classList.remove('active');
    emptyStateView.style.display = 'flex';
  }
  
  renderProjectList();
}

function saveCurrentProjectFields() {
  if (!activeProjectId) return;
  const project = projects.find(p => p.id === activeProjectId);
  if (!project) return;

  project.appName = appNameInput.value.trim();
  project.targetUrl = targetUrlInput.value.trim();
  project.appVersion = appVersionInput.value.trim();
  project.appDesc = appDescInput.value.trim();
  project.appAuthor = appAuthorInput.value.trim();
  project.iconPath = iconPathInput.value.trim();
  project.outputDir = outputDirInput.value.trim();

  syncToStorage();
}

appNameInput.addEventListener('input', () => {
  saveCurrentProjectFields();
  renderProjectList();
});

const inputsToWatch = [targetUrlInput, appVersionInput, appDescInput, appAuthorInput];
inputsToWatch.forEach(elem => {
  elem.addEventListener('input', saveCurrentProjectFields);
});

btnBrowseFolder.addEventListener('click', async () => {
  const folder = await window.electronAPI.selectFolder();
  if (folder) {
    outputDirInput.value = folder;
    saveCurrentProjectFields();
  }
});

btnBrowseIcon.addEventListener('click', async () => {
  const file = await window.electronAPI.selectIcon();
  if (file) {
    iconPathInput.value = file;
    saveCurrentProjectFields();
  }
});

// UPGRADED: Explicit Error Handling for Build Environment
btnBuild.addEventListener('click', async () => {
  if (!activeProjectId || isBuilding) return;
  const config = projects.find(p => p.id === activeProjectId);

  if (!config.targetUrl || config.targetUrl === 'https://' || !config.appName || !config.outputDir) {
    btnBuild.classList.remove('btn-flash');
    void btnBuild.offsetWidth; 
    btnBuild.classList.add('btn-flash');
    return;
  }

  isBuilding = true;
  btnBuild.disabled = true;
  btnCreateExe.disabled = true;
  progressBar.style.width = '0%';
  progressArea.style.display = 'block';
  
  const response = await window.electronAPI.buildEnv(config);

  // If the promise resolves but the success boolean is false, print the OS error
  if (!response.success) {
    progressText.textContent = `SYSTEM ERROR: ${response.message}`;
    progressText.style.color = 'var(--accent-red)';
    isBuilding = false;
    btnBuild.disabled = false;
    btnCreateExe.disabled = false;
  }
});

btnTestRun.addEventListener('click', async () => {
  if (isRunning) {
    await window.electronAPI.stopTestRun();
    return;
  }

  const outputDir = outputDirInput.value.trim();
  const response = await window.electronAPI.testRun(outputDir);
  
  if (!response.success && response.reason === 'not_built') {
    btnBuild.classList.remove('btn-flash');
    void btnBuild.offsetWidth; 
    btnBuild.classList.add('btn-flash');
    return;
  }

  if (response.success) {
    isRunning = true;
    btnTestRun.innerHTML = '⏹ Stop App';
    btnTestRun.classList.add('btn-stop');
  }
});

btnCreateExe.addEventListener('click', async () => {
  if (!activeProjectId || isBuilding) return;
  const outputDir = outputDirInput.value.trim();

  if (!outputDir) {
    btnCreateExe.classList.remove('btn-flash');
    void btnCreateExe.offsetWidth; 
    btnCreateExe.classList.add('btn-flash');
    return;
  }

  isBuilding = true;
  btnBuild.disabled = true;
  btnCreateExe.disabled = true;
  progressBar.style.width = '0%';
  progressArea.style.display = 'block';
  progressText.textContent = 'Initializing installer configuration...';
  progressText.style.color = 'var(--text-muted)';

  const response = await window.electronAPI.createInstaller(outputDir);

  if (!response.success) {
    if (response.reason === 'not_built') {
      btnBuild.classList.remove('btn-flash');
      void btnBuild.offsetWidth; 
      btnBuild.classList.add('btn-flash');
    } else {
      progressText.textContent = `Error: ${response.message}`;
      progressText.style.color = 'var(--accent-red)';
    }
    isBuilding = false;
    btnBuild.disabled = false;
    btnCreateExe.disabled = false;
  }
});

btnShowInstaller.addEventListener('click', async () => {
  const outputDir = outputDirInput.value.trim();
  
  if (!outputDir) {
    btnShowInstaller.classList.remove('btn-flash');
    void btnShowInstaller.offsetWidth; 
    btnShowInstaller.classList.add('btn-flash');
    return;
  }

  const response = await window.electronAPI.showInstaller(outputDir);
  
  if (!response.success) {
    progressArea.style.display = 'block';
    progressText.textContent = response.message;
    progressText.style.color = 'var(--accent-red)';
    progressBar.style.width = '0%';
    
    setTimeout(() => {
      if (!isBuilding) {
        progressArea.style.display = 'none';
        progressText.style.color = 'var(--text-muted)';
      }
    }, 3500);
  }
});

init();