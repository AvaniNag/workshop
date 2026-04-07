// State & constants
let hfApiKey = localStorage.getItem('hf_api_key') || '';
let hfChatHistory = [];
const HF_MODEL = 'openai/gpt-oss-120b';
const HF_API_BASE = 'https://router.huggingface.co/v1/chat/completions';
const FLUX_MODEL = 'black-forest-labs/FLUX.1-schnell';
const FLUX_API_URL = `https://router.huggingface.co/hf-inference/models/${FLUX_MODEL}`;

// Initialize Supabase Client
let supabase = null;
if (window.ENV && window.ENV.SUPABASE_URL && window.ENV.SUPABASE_ANON_KEY && window.supabase) {
    supabase = window.supabase.createClient(window.ENV.SUPABASE_URL, window.ENV.SUPABASE_ANON_KEY);
}

document.addEventListener('DOMContentLoaded', () => {
    // Populate API Key if exists
    if (hfApiKey) {
        document.getElementById('hf-api-key').value = hfApiKey;
    }

    // Configure marked.js
    marked.setOptions({
        breaks: true,
        gfm: true
    });

    // Sidebar navigation logic
    const navItems = document.querySelectorAll('.nav-item');
    const viewContainers = document.querySelectorAll('.view-container');

    navItems.forEach(item => {
        item.addEventListener('click', () => {
            // Remove active from all nav items
            navItems.forEach(nav => nav.classList.remove('active'));
            // Add active to clicked one
            item.classList.add('active');

            const targetViewId = item.getAttribute('data-view');
            
            // Show matching view, hide others
            viewContainers.forEach(view => {
                if (view.id === targetViewId) {
                    view.classList.remove('hidden');
                    view.classList.add('active');
                } else {
                    view.classList.add('hidden');
                    view.classList.remove('active');
                }
            });
        });
    });

    // HF Key save
    document.getElementById('save-hf-key').addEventListener('click', () => {
        const input = document.getElementById('hf-api-key');
        const key = input.value.trim();
        hfApiKey = key;
        localStorage.setItem('hf_api_key', key);
        showNotification('API Key saved successfully!', 'success');
    });

    // GPT-OSS-120B Chat logic
    const hfUserInput = document.getElementById('hf-user-input');
    const hfSendBtn = document.getElementById('hf-send-btn');
    const clearHfChat = document.getElementById('clear-hf-chat');

    hfUserInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendHfMessage();
        }
    });

    hfUserInput.addEventListener('input', function() {
        this.style.height = 'auto';
        this.style.height = Math.min(this.scrollHeight, 200) + 'px';
    });

    hfSendBtn.addEventListener('click', sendHfMessage);

    clearHfChat.addEventListener('click', () => {
        hfChatHistory = [];
        const messagesDiv = document.getElementById('hf-messages');
        messagesDiv.innerHTML = '';
        
        // Append cleared message
        const replyDiv = document.createElement('div');
        replyDiv.className = 'message assistant';
        replyDiv.innerHTML = `
            <div class="message-content">
                <p>🗑️ Chat cleared!</p>
            </div>
        `;
        messagesDiv.appendChild(replyDiv);
    });

    // Setup Toast Container
    const toastContainer = document.createElement('div');
    toastContainer.className = 'toast-container';
    document.body.appendChild(toastContainer);

    // FLUX.1-schnell Image Generation logic
    const imgGenerateBtn = document.getElementById('img-generate-btn');
    const imgPrompt = document.getElementById('img-prompt');

    imgGenerateBtn.addEventListener('click', generateImage);
    imgPrompt.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.ctrlKey) {
            e.preventDefault();
            generateImage();
        }
    });
});

async function sendHfMessage() {
    const inputEl = document.getElementById('hf-user-input');
    const messagesDiv = document.getElementById('hf-messages');
    const text = inputEl.value.trim();

    if (!text) return;
    if (!hfApiKey) {
        showNotification('Please enter your HF API Token first.', 'error');
        return;
    }

    // Clear input
    inputEl.value = '';
    inputEl.style.height = 'auto';

    // Append user bubble
    const userDiv = document.createElement('div');
    userDiv.className = 'message user';
    userDiv.innerHTML = `
        <div class="message-content">
            <p>${escapeHtml(text)}</p>
        </div>
    `;
    messagesDiv.appendChild(userDiv);
    messagesDiv.scrollTop = messagesDiv.scrollHeight;

    // Push to history
    hfChatHistory.push({ role: 'user', content: text });

    // Save user message to Supabase
    if (supabase) {
        supabase.from('chat_messages').insert([{ role: 'user', content: text }])
            .then(({ error }) => { if (error) console.error("Supabase user insert error:", error); });
    }

    // Show loading indicator
    const loadingDiv = document.createElement('div');
    loadingDiv.className = 'message assistant loading-msg';
    loadingDiv.innerHTML = `
        <div class="message-content">
            <div class="typing-indicator">
                <span></span><span></span><span></span>
            </div>
        </div>
    `;
    messagesDiv.appendChild(loadingDiv);
    messagesDiv.scrollTop = messagesDiv.scrollHeight;

    try {
        const reply = await callHfApi(hfChatHistory);
        
        // Remove loading
        messagesDiv.removeChild(loadingDiv);

        // Append assistant response
        const replyDiv = document.createElement('div');
        replyDiv.className = 'message assistant';
        
        const contentDiv = document.createElement('div');
        contentDiv.className = 'message-content';
        contentDiv.innerHTML = marked.parse(reply);
        replyDiv.appendChild(contentDiv);
        
        // Highlight code blocks
        contentDiv.querySelectorAll('pre code').forEach((block) => {
            Prism.highlightElement(block);
        });

        messagesDiv.appendChild(replyDiv);
        messagesDiv.scrollTop = messagesDiv.scrollHeight;

        // Push to history
        hfChatHistory.push({ role: 'assistant', content: reply });

        // Save assistant message to Supabase
        if (supabase) {
            supabase.from('chat_messages').insert([{ role: 'assistant', content: reply }])
                .then(({ error }) => { if (error) console.error("Supabase assistant insert error:", error); });
        }

    } catch (err) {
        if (messagesDiv.contains(loadingDiv)) {
            messagesDiv.removeChild(loadingDiv);
        }
        showNotification(err.message, 'error');
    }
}

async function callHfApi(history) {
    const res = await fetch(HF_API_BASE, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${hfApiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            model: HF_MODEL,
            messages: [{role: 'system', content: 'You are GPT-OSS 120B, a highly intelligent AI assistant.'}, ...history],
            max_tokens: 2048,
            temperature: 0.7,
            stream: false
        })
    });

    if (!res.ok) {
        let errJson;
        try {
            errJson = await res.json();
        } catch(e) {}
        const errorMsg = errJson && errJson.error ? errJson.error : `HTTP error! status: ${res.status}`;
        throw new Error(errorMsg);
    }

    const data = await res.json();
    if (data.choices && data.choices.length > 0 && data.choices[0].message) {
        return data.choices[0].message.content;
    } else {
        throw new Error('Invalid response received from API');
    }
}

async function generateImage() {
    const promptEl = document.getElementById('img-prompt');
    const prompt = promptEl.value.trim();

    if (!prompt) return;
    if (!hfApiKey) {
        showNotification('Please enter your HF API Token first.', 'error');
        return;
    }

    const steps = document.getElementById('img-steps').value;
    const seed = document.getElementById('img-seed').value;
    
    setImgLoading(true);

    const bodyObj = {
        inputs: prompt,
        parameters: {
            num_inference_steps: parseInt(steps)
        }
    };
    
    if (seed && seed.trim() !== '') {
        bodyObj.parameters.seed = parseInt(seed);
    }

    try {
        const res = await fetch(FLUX_API_URL, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${hfApiKey}`,
                'Content-Type': 'application/json',
                'Accept': 'image/png'
            },
            body: JSON.stringify(bodyObj)
        });

        if (!res.ok) {
            let errorMsg = `HTTP error! status: ${res.status}`;
            try {
                const errJson = await res.json();
                errorMsg = errJson.error || errorMsg;
            } catch(e) {}
            throw new Error(errorMsg);
        }

        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);

        const outContainer = document.getElementById('img-output');
        outContainer.innerHTML = '';
        outContainer.className = 'img-output-result';

        const img = document.createElement('img');
        img.className = 'generated-image';
        img.src = objectUrl;
        outContainer.appendChild(img);

        const dlObj = document.getElementById('img-download');
        dlObj.href = objectUrl;
        dlObj.download = `flux-${Date.now()}.png`;
        
        document.getElementById('img-actions').classList.remove('hidden');
        showNotification('Image generated! 🎨', 'success');

    } catch(err) {
        const outContainer = document.getElementById('img-output');
        outContainer.className = 'img-output-placeholder';
        outContainer.innerHTML = `
            <div class="placeholder-content">
                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
                <p style="color: #ef4444">Error: ${escapeHtml(err.message)}</p>
            </div>
        `;
        showNotification(err.message, 'error');
    } finally {
        setImgLoading(false);
    }
}

function setImgLoading(isLoading) {
    const btn = document.getElementById('img-generate-btn');
    const outContainer = document.getElementById('img-output');
    const actions = document.getElementById('img-actions');

    if (isLoading) {
        btn.disabled = true;
        btn.innerHTML = `<div class="btn-spinner"></div><span>Generating...</span>`;
        
        outContainer.className = 'img-output-placeholder';
        outContainer.innerHTML = `
            <div class="flux-loader">
                <div class="flux-bar"></div>
                <div class="flux-bar"></div>
                <div class="flux-bar"></div>
                <div class="flux-bar"></div>
            </div>
        `;
        actions.classList.add('hidden');
    } else {
        btn.disabled = false;
        btn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg><span>Generate Image</span>`;
    }
}

function showNotification(message, type) {
    const container = document.querySelector('.toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;

    container.appendChild(toast);

    setTimeout(() => {
        toast.classList.add('fade-out');
        toast.addEventListener('animationend', () => {
            toast.remove();
        });
    }, 3000);
}

function escapeHtml(unsafe) {
    return unsafe
         .replace(/&/g, "&amp;")
         .replace(/</g, "&lt;")
         .replace(/>/g, "&gt;")
         .replace(/"/g, "&quot;")
         .replace(/'/g, "&#039;");
}
