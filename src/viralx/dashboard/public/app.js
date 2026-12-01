// ViralX Dashboard Client
document.addEventListener('DOMContentLoaded', () => {
  // Tab Switcher
  const navItems = document.querySelectorAll('.nav-item');
  const tabContents = document.querySelectorAll('.tab-content');
  const tabTitle = document.getElementById('tab-title');
  const tabSubtitle = document.getElementById('tab-subtitle');

  const tabMeta = {
    overview: {
      title: 'Executive Content Growth Overview',
      subtitle: 'Real-time performance analytics, active channels, and growth velocity.',
    },
    trends: {
      title: 'Scouted Trends & Competing Hooks',
      subtitle: 'Live psychological hook variations and viral potential ratings.',
    },
    studio: {
      title: 'AI Video Studio & Drafts Queue',
      subtitle: 'Pre-generated 9:16 multi-scene video reels ready for publishing.',
    },
    learning: {
      title: 'Self-Learning Strategy Matrix',
      subtitle: 'Continuous learnings, high-converting trigger words, and account rules.',
    },
    devops: {
      title: 'Autonomous GitHub Repository Improver',
      subtitle: 'Automated health audits, verified builds, and self-committed improvements.',
    },
  };

  navItems.forEach(item => {
    item.addEventListener('click', () => {
      const tabKey = item.dataset.tab;
      navItems.forEach(n => n.classList.remove('active'));
      tabContents.forEach(c => c.classList.remove('active'));

      item.classList.add('active');
      const target = document.getElementById(`tab-${tabKey}`);
      if (target) target.classList.add('active');

      if (tabMeta[tabKey]) {
        tabTitle.textContent = tabMeta[tabKey].title;
        tabSubtitle.textContent = tabMeta[tabKey].subtitle;
      }

      loadTabData(tabKey);
    });
  });

  // Action Buttons
  document.getElementById('btn-trigger-audit')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-trigger-audit');
    btn.textContent = '⏳ Refreshing...';
    btn.disabled = true;
    try {
      await fetch('/api/action/audit', { method: 'POST' });
      await loadOverview();
    } catch (err) {
      alert('Error triggering audit: ' + err.message);
    } finally {
      btn.textContent = '🔄 Refresh Insights';
      btn.disabled = false;
    }
  });

  document.getElementById('btn-generate-draft')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-generate-draft');
    btn.textContent = '🎬 Generating...';
    btn.disabled = true;
    try {
      const res = await fetch('/api/action/draft', { method: 'POST' });
      const data = await res.json();
      alert(`Draft created successfully! Topic: "${data.data.topic}"`);
      await loadDrafts();
    } catch (err) {
      alert('Error generating draft: ' + err.message);
    } finally {
      btn.textContent = '⚡ Generate Draft Reel';
      btn.disabled = false;
    }
  });

  document.getElementById('btn-scout-now')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-scout-now');
    btn.textContent = '🔍 Scouting...';
    btn.disabled = true;
    try {
      await fetch('/api/action/scout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel: 'TECH_MEME_CHANNEL' }),
      });
      await loadTrends();
    } catch (err) {
      alert('Error scouting: ' + err.message);
    } finally {
      btn.textContent = '🔍 Scout Fresh Trends';
      btn.disabled = false;
    }
  });

  function loadTabData(tab) {
    if (tab === 'overview') loadOverview();
    if (tab === 'trends') loadTrends();
    if (tab === 'studio') loadDrafts();
    if (tab === 'learning') loadLearning();
    if (tab === 'devops') loadDevOps();
  }

  // 1. Load Overview
  async function loadOverview() {
    try {
      const res = await fetch('/api/overview');
      const json = await res.json();
      const report = json.data;
      if (!report || !report.accounts) return;

      const tech = report.accounts.tech || {};
      const story = report.accounts.story || {};

      document.getElementById('tech-handle').textContent = tech.handle || '@officeseghartak97';
      document.getElementById('tech-posts-count').textContent = tech.recentPosts?.length || 0;
      document.getElementById('tech-likes-count').textContent = (tech.recentPosts || []).reduce((s, p) => s + p.likeCount, 0);

      document.getElementById('story-handle').textContent = story.handle || '@kahanikiduniya58';
      document.getElementById('story-posts-count').textContent = story.recentPosts?.length || 0;
      document.getElementById('story-likes-count').textContent = (story.recentPosts || []).reduce((s, p) => s + p.likeCount, 0);

      const allPosts = [...(tech.recentPosts || []), ...(story.recentPosts || [])];
      const avgEng = allPosts.length > 0
        ? (allPosts.reduce((s, p) => s + p.engagementRate, 0) / allPosts.length).toFixed(1)
        : '0.0';
      document.getElementById('avg-engagement').textContent = `${avgEng}%`;

      const tbody = document.getElementById('overview-posts-body');
      if (allPosts.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="loading-td">No posts sampled yet. Click "Refresh Insights" to query Meta API.</td></tr>`;
        return;
      }

      tbody.innerHTML = allPosts
        .slice(0, 10)
        .map(p => `
          <tr>
            <td><strong>${p.account === 'tech' ? '@officeseghartak97' : '@kahanikiduniya58'}</strong></td>
            <td>${p.caption.split('\n')[0].slice(0, 48)}...</td>
            <td><span class="badge ${p.mediaType.includes('REEL') || p.mediaType.includes('VIDEO') ? 'badge-purple' : 'badge-cyan'}">${p.mediaType}</span></td>
            <td>${p.likeCount}</td>
            <td>${p.commentsCount}</td>
            <td>${p.engagementRate}%</td>
            <td>${p.permalink ? `<a href="${p.permalink}" target="_blank" style="color:#38bdf8; text-decoration:none;">View ↗</a>` : '—'}</td>
          </tr>
        `)
        .join('');
    } catch (err) {
      console.error('Error loading overview:', err);
    }
  }

  // 2. Load Trends
  async function loadTrends() {
    const container = document.getElementById('trends-container');
    try {
      const res = await fetch('/api/trends');
      const json = await res.json();
      const opps = json.data?.opportunities || [];

      if (opps.length === 0) {
        container.innerHTML = `<div class="loading-state">No trends scouted yet. Click "Scout Fresh Trends" above!</div>`;
        return;
      }

      container.innerHTML = opps
        .map((o, idx) => `
          <div class="card">
            <div class="flex-between">
              <span class="badge badge-amber">Score: ${o.estimatedViralityScore}/100</span>
              <span class="badge badge-cyan">${o.targetChannel}</span>
            </div>
            <h3 style="margin-top:12px; margin-bottom:8px;">${idx + 1}. ${o.topic}</h3>
            <p style="color:#94a3b8; font-size:13px; margin-bottom:16px;">${o.whyItCouldGoViral}</p>

            <div style="background:rgba(255,255,255,0.02); padding:12px; border-radius:8px; font-size:12px;">
              <div style="margin-bottom:6px;"><strong style="color:#38bdf8;">Hook A (Curiosity):</strong> "${o.hookVariations.hookA_Curiosity}"</div>
              <div style="margin-bottom:6px;"><strong style="color:#f59e0b;">Hook B (Shock):</strong> "${o.hookVariations.hookB_Shock}"</div>
              <div><strong style="color:#10b981;">Hook C (Value):</strong> "${o.hookVariations.hookC_DirectValue}"</div>
            </div>
          </div>
        `)
        .join('');
    } catch (err) {
      container.innerHTML = `<div class="loading-state">Error loading trends.</div>`;
    }
  }

  // 3. Load Drafts
  async function loadDrafts() {
    const container = document.getElementById('drafts-container');
    try {
      const res = await fetch('/api/drafts');
      const json = await res.json();
      const drafts = json.data || [];

      if (drafts.length === 0) {
        container.innerHTML = `<div class="loading-state">No drafts currently in queue. Click "Generate Draft Reel" above!</div>`;
        return;
      }

      container.innerHTML = drafts
        .map(d => `
          <div class="card">
            <div class="flex-between">
              <span class="badge badge-purple">${d.format}</span>
              <span class="badge ${d.status === 'PUBLISHED' ? 'badge-green' : 'badge-amber'}">${d.status}</span>
            </div>
            <h3 style="margin-top:12px;">${d.topic}</h3>
            <p style="color:#94a3b8; font-size:13px; margin: 10px 0;">"${d.hookLine}"</p>
            <div style="font-size:12px; color:#64748b;">Created: ${new Date(d.createdAt).toLocaleString()}</div>
          </div>
        `)
        .join('');
    } catch (err) {
      container.innerHTML = `<div class="loading-state">Error loading drafts.</div>`;
    }
  }

  // 4. Load Learning Matrix
  async function loadLearning() {
    try {
      const res = await fetch('/api/learning');
      const json = await res.json();
      const k = json.data || {};

      const winList = document.getElementById('winning-patterns-list');
      winList.innerHTML = `
        <li><strong>Best Hook Style:</strong> ${k.winningPatterns?.bestPerformingHookStyle || 'CURIOSITY'}</li>
        <li><strong>Preferred Format:</strong> ${k.winningPatterns?.bestPerformingFormat || 'REELS'}</li>
        <li><strong>Optimal Caption Length:</strong> ${k.winningPatterns?.optimalCaptionLength || '2-3 sentences'}</li>
        <li><strong>Top Trigger Words:</strong> ${(k.winningPatterns?.topAudienceTriggerWords || []).join(', ')}</li>
      `;

      const rulesList = document.getElementById('strategic-rules-list');
      rulesList.innerHTML = (k.strategicRules || [])
        .map(r => `<li>${r}</li>`)
        .join('');
    } catch (err) {
      console.error('Error loading learning matrix:', err);
    }
  }

  // 5. Load DevOps
  async function loadDevOps() {
    try {
      const res = await fetch('/api/improvements');
      const json = await res.json();
      const audit = json.audit || {};
      const history = json.history || [];

      const statusEl = document.getElementById('devops-audit-status');
      statusEl.textContent = audit.healthy
        ? '✓ Repository Status: HEALTHY • TypeScript compiles cleanly with 0 errors • Assets intact.'
        : `⚠️ Repository Status: ATTENTION • ${audit.issuesFound.join(' • ')}`;

      const tbody = document.getElementById('devops-history-body');
      if (history.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" class="loading-td">No autonomous self-improvements logged yet.</td></tr>`;
        return;
      }

      tbody.innerHTML = history
        .map(h => `
          <tr>
            <td>${new Date(h.timestamp).toLocaleString()}</td>
            <td><span class="badge badge-cyan">${h.category}</span></td>
            <td>${h.description}</td>
            <td><span class="badge ${h.status === 'COMMITTED' ? 'badge-green' : 'badge-amber'}">${h.status}</span></td>
          </tr>
        `)
        .join('');
    } catch (err) {
      console.error('Error loading DevOps:', err);
    }
  }

  // Initial load
  loadOverview();
});
