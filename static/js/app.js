// --- STATE MANAGEMENT ---
let currentTab = 'chat';
let intentsDataset = null;
let selectedIntentIndex = null;
let currentRetraining = false;
let probChart = null;

// --- DOM ELEMENTS ON LOAD ---
document.addEventListener('DOMContentLoaded', () => {
    // Initial fetch of statistics and intents
    fetchStats();
    loadIntentsDataset();
    
    // Auto-scroll chat box
    const messagesBox = document.getElementById('chat-messages-box');
    messagesBox.scrollTop = messagesBox.scrollHeight;
});

// --- TAB ROUTING ---
function switchTab(tabId) {
    if (tabId === currentTab) return;
    
    // Toggle active classes on tabs
    document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
    document.getElementById(`tab-${tabId}`).classList.add('active');
    
    // Toggle active classes on buttons
    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    document.getElementById(`btn-${tabId}-tab`).classList.add('active');
    
    currentTab = tabId;
    
    // If switching to intent manager, reload database to ensure fresh copy
    if (tabId === 'intents') {
        loadIntentsDataset();
    }
}

// --- TOAST NOTIFICATIONS ---
function showToast(message, type = 'info', duration = 4000) {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    let iconClass = 'fa-circle-info';
    if (type === 'success') iconClass = 'fa-circle-check';
    if (type === 'error') iconClass = 'fa-triangle-exclamation';
    
    toast.innerHTML = `
        <i class="fa-solid ${iconClass}"></i>
        <div class="toast-msg">${message}</div>
    `;
    
    container.appendChild(toast);
    
    // Remove after duration
    setTimeout(() => {
        toast.style.animation = 'toastSlideIn 0.3s cubic-bezier(0.18, 0.89, 0.32, 1.25) reverse forwards';
        setTimeout(() => toast.remove(), 300);
    }, duration);
}

// --- FETCH & UPDATE SYSTEM STATISTICS ---
async function fetchStats() {
    try {
        const response = await fetch('/api/stats');
        const data = await response.json();
        
        if (data.status === 'success' && data.stats) {
            const stats = data.stats;
            document.getElementById('stat-total-patterns').innerText = stats.total_patterns || 0;
            document.getElementById('stat-unique-tags').innerText = stats.unique_tags || 0;
            document.getElementById('stat-avg-words').innerText = stats.avg_pattern_word_count || '0';
            document.getElementById('stat-max-words').innerText = stats.max_pattern_word_count || '0';
        }
    } catch (err) {
        console.error("Error fetching stats:", err);
    }
}

// --- CHATSTUDIO LOGIC ---

// Send a predefined prompt
function sendQuickPrompt(promptText) {
    const chatInput = document.getElementById('chat-input');
    chatInput.value = promptText;
    document.getElementById('chat-form').dispatchEvent(new Event('submit'));
}

function clearChat() {
    const box = document.getElementById('chat-messages-box');
    box.innerHTML = `
        <div class="msg-wrapper bot">
            <div class="msg-avatar"><i class="fa-solid fa-robot"></i></div>
            <div class="msg-content">
                <p>Chat history cleared. Send a message to start analyzing new inputs!</p>
                <span class="msg-time">Just now</span>
            </div>
        </div>
    `;
    
    // Hide chart
    document.getElementById('no-chart-data').style.display = 'flex';
    const canvas = document.getElementById('probabilities-chart');
    canvas.style.display = 'none';
    if (probChart) {
        probChart.destroy();
        probChart = null;
    }
}

async function handleSendMessage(event) {
    event.preventDefault();
    
    const chatInput = document.getElementById('chat-input');
    const messageText = chatInput.value.trim();
    if (!messageText) return;
    
    // Clear input
    chatInput.value = '';
    
    // 1. Render User Message
    appendMessage(messageText, 'user');
    
    // 2. Show Typing Indicator
    const typingIndicator = document.getElementById('typing-indicator');
    typingIndicator.style.display = 'flex';
    const messagesBox = document.getElementById('chat-messages-box');
    messagesBox.scrollTop = messagesBox.scrollHeight;
    
    // 3. Make POST request to backend API
    const threshold = document.getElementById('input-threshold').value;
    
    try {
        const response = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: messageText, threshold: threshold })
        });
        
        const data = await response.json();
        
        // Hide typing indicator
        typingIndicator.style.display = 'none';
        
        if (data.status === 'success') {
            // Append bot response
            const metadataStr = `Confidence: ${(data.confidence * 100).toFixed(1)}% | Tag: <code>${data.tag}</code>`;
            appendMessage(data.response, 'bot', metadataStr);
            
            // Render probabilities chart
            updateProbabilitiesChart(data.probabilities);
        } else {
            appendMessage(`Error: ${data.message}`, 'bot');
        }
    } catch (err) {
        typingIndicator.style.display = 'none';
        appendMessage("An error occurred connecting to the backend. Is the server running?", 'bot');
        console.error(err);
    }
    
    messagesBox.scrollTop = messagesBox.scrollHeight;
}

function appendMessage(text, sender, metadata = '') {
    const box = document.getElementById('chat-messages-box');
    const msgWrapper = document.createElement('div');
    msgWrapper.className = `msg-wrapper ${sender}`;
    
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const avatarIcon = sender === 'bot' ? 'fa-robot' : 'fa-user';
    
    let metadataHTML = '';
    if (metadata) {
        metadataHTML = `<div class="msg-metadata">${metadata}</div>`;
    }
    
    msgWrapper.innerHTML = `
        <div class="msg-avatar"><i class="fa-solid ${avatarIcon}"></i></div>
        <div class="msg-content">
            <p>${text}</p>
            ${metadataHTML}
            <span class="msg-time">${time}</span>
        </div>
    `;
    
    box.appendChild(msgWrapper);
}

// --- CHART RENDERING (Chart.js) ---
function updateProbabilitiesChart(probabilities) {
    const noData = document.getElementById('no-chart-data');
    const canvas = document.getElementById('probabilities-chart');
    
    noData.style.display = 'none';
    canvas.style.display = 'block';
    
    // Sort and get top 5 probabilities
    const sorted = Object.entries(probabilities)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5);
        
    const labels = sorted.map(item => item[0]);
    const values = sorted.map(item => parseFloat((item[1] * 100).toFixed(1)));
    
    const ctx = canvas.getContext('2d');
    
    if (probChart) {
        probChart.data.labels = labels;
        probChart.data.datasets[0].data = values;
        probChart.update();
    } else {
        probChart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Confidence %',
                    data: values,
                    backgroundColor: [
                        'rgba(99, 102, 241, 0.85)', // Indigo
                        'rgba(139, 92, 246, 0.7)',  // Violet
                        'rgba(6, 182, 212, 0.6)',   // Cyan
                        'rgba(255, 255, 255, 0.1)',  // Dim White
                        'rgba(255, 255, 255, 0.05)'
                    ],
                    borderColor: [
                        '#6366f1',
                        '#8b5cf6',
                        '#06b6d4',
                        'rgba(255,255,255,0.2)',
                        'rgba(255,255,255,0.1)'
                    ],
                    borderWidth: 1,
                    borderRadius: 4,
                    barThickness: 16
                }]
            },
            options: {
                indexAxis: 'y', // Horizontal bars
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: function(context) {
                                return ` ${context.parsed.x}%`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { color: 'rgba(255, 255, 255, 0.05)' },
                        ticks: { color: '#8a8f9d', font: { family: 'Outfit' } },
                        min: 0,
                        max: 100
                    },
                    y: {
                        grid: { display: false },
                        ticks: { color: '#f3f4f6', font: { family: 'Outfit', weight: 'bold' } }
                    }
                }
            }
        });
    }
}

// --- LIVE MODEL RETRAINING ---
async function retrainModel() {
    if (currentRetraining) return;
    
    currentRetraining = true;
    const btn = document.querySelector('.config-card .primary-btn');
    const selectModel = document.getElementById('select-model');
    const ngramMin = document.getElementById('ngram-min');
    const ngramMax = document.getElementById('ngram-max');
    
    // Save original button state
    const origHTML = btn.innerHTML;
    btn.innerHTML = `<i class="fa-solid fa-rotate fa-spin"></i> Training...`;
    btn.disabled = true;
    
    try {
        const response = await fetch('/api/retrain', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model_type: selectModel.value,
                ngram_min: parseInt(ngramMin.value),
                ngram_max: parseInt(ngramMax.value)
            })
        });
        
        const data = await response.json();
        
        if (data.status === 'success') {
            showToast("Model successfully trained & loaded!", 'success');
            
            // Update Active Model Label in header
            const modelNames = {
                'logistic_regression': 'Logistic Regression',
                'svc': 'Support Vector Classifier (Calibrated)',
                'naive_bayes': 'Multinomial Naive Bayes'
            };
            const activeModelName = modelNames[selectModel.value] || 'Custom Model';
            document.getElementById('active-model-lbl').innerText = `Model: ${activeModelName} (N-grams: ${ngramMin.value}-${ngramMax.value})`;
            
            // Refetch Stats
            fetchStats();
        } else {
            showToast(data.message, 'error');
        }
    } catch (err) {
        showToast("Server connection error during training.", 'error');
        console.error(err);
    } finally {
        btn.innerHTML = origHTML;
        btn.disabled = false;
        currentRetraining = false;
    }
}

// --- INTENT MANAGER DATABASE CONTROL ---

// Load all intents
async function loadIntentsDataset() {
    try {
        const response = await fetch('/api/intents');
        const data = await response.json();
        
        intentsDataset = data;
        renderIntentsList();
        
        // Deselect or keep index if valid
        if (selectedIntentIndex !== null && selectedIntentIndex < intentsDataset.intents.length) {
            selectIntent(selectedIntentIndex);
        } else {
            selectedIntentIndex = null;
            document.getElementById('editor-no-selection').style.display = 'flex';
            document.getElementById('editor-form-container').style.display = 'none';
        }
    } catch (err) {
        showToast("Error loading intent dataset.", 'error');
        console.error(err);
    }
}

// Render tag list sidebar
function renderIntentsList() {
    const ul = document.getElementById('intents-ul');
    ul.innerHTML = '';
    
    if (!intentsDataset || !intentsDataset.intents) return;
    
    intentsDataset.intents.forEach((intent, idx) => {
        const li = document.createElement('li');
        const patternsCount = intent.patterns.length;
        const activeClass = selectedIntentIndex === idx ? 'selected' : '';
        
        li.innerHTML = `
            <button class="intent-item-btn ${activeClass}" onclick="selectIntent(${idx})">
                <span><i class="fa-solid fa-hashtag"></i> ${escapeHTML(intent.tag)}</span>
                <span class="tag-count">${patternsCount} ph.</span>
            </button>
        `;
        ul.appendChild(li);
    });
}

// Filter tags inside sidebar search
function filterIntents() {
    const query = document.getElementById('intent-search').value.toLowerCase();
    const items = document.querySelectorAll('#intents-ul li');
    
    items.forEach((item, idx) => {
        const tagText = intentsDataset.intents[idx].tag.toLowerCase();
        if (tagText.includes(query)) {
            item.style.display = 'block';
        } else {
            item.style.display = 'none';
        }
    });
}

// Display intent information in editor form
function selectIntent(index) {
    selectedIntentIndex = index;
    const intent = intentsDataset.intents[index];
    
    // Select styling
    renderIntentsList();
    
    // Show form, hide empty state
    document.getElementById('editor-no-selection').style.display = 'none';
    document.getElementById('editor-form-container').style.display = 'flex';
    
    // Tag title field
    document.getElementById('editor-tag-input').value = intent.tag;
    
    // Patterns container
    const patternsBox = document.getElementById('patterns-inputs-box');
    patternsBox.innerHTML = '';
    intent.patterns.forEach(pattern => {
        addPatternInput(pattern);
    });
    
    // Responses container
    const responsesBox = document.getElementById('responses-inputs-box');
    responsesBox.innerHTML = '';
    intent.responses.forEach(response => {
        addResponseInput(response);
    });
}

// Dynamic Input Creation
function addPatternInput(val = '') {
    const box = document.getElementById('patterns-inputs-box');
    const row = document.createElement('div');
    row.className = 'input-row pattern-row';
    row.innerHTML = `
        <input type="text" value="${escapeHTML(val)}" placeholder="Type pattern phrase..." required>
        <button class="delete-row-btn" onclick="this.parentElement.remove()" title="Delete pattern">
            <i class="fa-solid fa-xmark"></i>
        </button>
    `;
    box.appendChild(row);
}

function addResponseInput(val = '') {
    const box = document.getElementById('responses-inputs-box');
    const row = document.createElement('div');
    row.className = 'input-row response-row';
    row.innerHTML = `
        <input type="text" value="${escapeHTML(val)}" placeholder="Type bot response..." required>
        <button class="delete-row-btn" onclick="this.parentElement.remove()" title="Delete response">
            <i class="fa-solid fa-xmark"></i>
        </button>
    `;
    box.appendChild(row);
}

// Add placeholder for a brand new intent
function addNewIntentPlaceholder() {
    if (!intentsDataset) return;
    
    const newIntent = {
        tag: "new_tag_" + Math.floor(Math.random() * 1000),
        patterns: ["New training pattern"],
        responses: ["New response greeting"]
    };
    
    intentsDataset.intents.push(newIntent);
    selectedIntentIndex = intentsDataset.intents.length - 1;
    
    renderIntentsList();
    selectIntent(selectedIntentIndex);
    
    // Focus tag input
    document.getElementById('editor-tag-input').focus();
    document.getElementById('editor-tag-input').select();
}

// Delete intent
function deleteCurrentIntent() {
    if (selectedIntentIndex === null || !intentsDataset) return;
    
    if (confirm(`Are you sure you want to delete the intent: "${intentsDataset.intents[selectedIntentIndex].tag}"?`)) {
        intentsDataset.intents.splice(selectedIntentIndex, 1);
        selectedIntentIndex = null;
        
        renderIntentsList();
        
        document.getElementById('editor-no-selection').style.display = 'flex';
        document.getElementById('editor-form-container').style.display = 'none';
        
        showToast("Intent removed from list. Click 'Save & Compile' to write change to database.", 'info');
    }
}

// Save back to JSON Database API
async function saveIntents() {
    if (selectedIntentIndex === null || !intentsDataset) return;
    
    const tagVal = document.getElementById('editor-tag-input').value.trim();
    if (!tagVal) {
        showToast("Intent tag name cannot be empty.", 'error');
        return;
    }
    
    // Check for duplicates
    const duplicateIdx = intentsDataset.intents.findIndex((item, idx) => item.tag === tagVal && idx !== selectedIntentIndex);
    if (duplicateIdx !== -1) {
        showToast(`Duplicate tag: "${tagVal}" is already used.`, 'error');
        return;
    }
    
    // Compile Patterns
    const patternInputs = document.querySelectorAll('.pattern-row input');
    const patterns = [];
    patternInputs.forEach(input => {
        const val = input.value.trim();
        if (val) patterns.push(val);
    });
    
    // Compile Responses
    const responseInputs = document.querySelectorAll('.response-row input');
    const responses = [];
    responseInputs.forEach(input => {
        const val = input.value.trim();
        if (val) responses.push(val);
    });
    
    if (patterns.length === 0) {
        showToast("At least one training pattern is required.", 'error');
        return;
    }
    if (responses.length === 0) {
        showToast("At least one response is required.", 'error');
        return;
    }
    
    // Save to local object state
    intentsDataset.intents[selectedIntentIndex].tag = tagVal;
    intentsDataset.intents[selectedIntentIndex].patterns = patterns;
    intentsDataset.intents[selectedIntentIndex].responses = responses;
    
    // Post to Server
    try {
        const response = await fetch('/api/intents', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(intentsDataset)
        });
        
        const data = await response.json();
        
        if (data.status === 'success') {
            showToast("Intent database saved successfully!", 'success');
            
            // Reload list with new names and counts
            renderIntentsList();
            selectIntent(selectedIntentIndex);
            
            // Flash a tip asking user to retrain
            showToast("Remember to retrain the model to apply changes!", 'info', 6000);
        } else {
            showToast(data.message, 'error');
        }
    } catch (err) {
        showToast("Error saving intents to server.", 'error');
        console.error(err);
    }
}

// --- HELPERS ---
function escapeHTML(str) {
    if (!str) return '';
    return str.replace(/[&<>'"]/g, 
        tag => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            "'": '&#39;',
            '"': '&quot;'
        }[tag] || tag)
    );
}
