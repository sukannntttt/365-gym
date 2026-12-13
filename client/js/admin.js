// Admin panel JavaScript

async function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `<span>${message}</span>`;

  container.appendChild(toast);

  setTimeout(() => {
    if (toast.parentNode) toast.remove();
  }, 4000);
}

async function loadAdminStats() {
  try {
    const data = await authFetch('/api/admin/users');
    if (data.success && data.users) {
      document.getElementById('stat-total-users').textContent = data.totalUsers;
      document.getElementById('stat-total-workouts').textContent = data.totalWorkouts;
      document.getElementById('stat-total-progress').textContent = data.totalProgress;

      renderUsersTable(data.users);
    }
  } catch (err) {
    console.error('Failed to load admin stats:', err);
    await showToast('Failed to load admin stats', 'error');
  }
}

function renderUsersTable(users) {
  const tbody = document.getElementById('users-tbody');
  tbody.innerHTML = '';

  users.forEach(user => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${user.name}</td>
      <td>${user.email}</td>
      <td>${user.age || '—'}</td>
      <td>${user.goal || '—'}</td>
      <td>${user.pendingTxnId ? `${user.pendingTxnId} (${user.pendingTier || '—'})` : (user.feeDueDate ? new Date(user.feeDueDate).toLocaleDateString() : '—')}</td>
      <td>${user.membershipTier || 'Free'}</td>
      <td><span class="role-${user.role}">${user.role}</span></td>
      <td>
        ${user.role !== 'superAdmin' ? `<button class="btn-sm" onclick="promoteUser('${user.email}')">Promote to Admin</button>` : ''}
      </td>
    `;
    tbody.appendChild(tr);
  });
}

async function promoteUser(email) {
  // Use custom confirm dialog
  const confirmed = await window.showConfirm('Confirm Promotion', `Promote ${email} to admin?`);
  if (!confirmed) return;

  try {
    const data = await authFetch('/api/admin/promote', {
      method: 'POST',
      body: JSON.stringify({ email })
    });

    if (data.success) {
      await showToast('User promoted successfully', 'success');
      loadAdminStats();
    } else {
      await showToast(data.message || 'Failed to promote user', 'error');
    }
  } catch (err) {
    console.error('Promote error:', err);
    await showToast('Network error. Try again.', 'error');
  }
}

// Admin Invitations
async function openInviteModal() {
  // Use custom prompt dialog
  const email = await window.showPrompt('Invite Admin', 'Enter email to invite:', '');
  if (!email) return;

  const role = await window.showConfirm('Select Role', 'Invite as superAdmin?') ? 'superAdmin' : 'admin';

  try {
    const data = await authFetch('/api/admin/invitations', {
      method: 'POST',
      body: JSON.stringify({ email, role })
    });

    if (data.success) {
      await showToast(`Invitation sent to ${email}! Token: ${data.invitation.token}`, 'success');
    } else {
      await showToast(data.message || 'Failed to send invitation', 'error');
    }
  } catch (err) {
    console.error('Invitation error:', err);
    await showToast('Network error. Try again.', 'error');
  }
}

async function loadInvitations() {
  try {
    const data = await authFetch('/api/admin/invitations');
    if (data.success) {
      console.log('Invitations:', data.invitations);
    }
  } catch (err) {
    console.error('Failed to load invitations:', err);
  }
}

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
  const user = await getMe();
  if (!user || user.role !== 'admin' && user.role !== 'superAdmin') {
    window.location.href = 'dashboard.html';
    return;
  }

  loadAdminStats();
  loadInvitations();

  // Add invitation button to page header
  const header = document.querySelector('.page-header');
  if (header && user.role === 'superAdmin') {
    const btn = document.createElement('button');
    btn.className = 'btn-primary';
    btn.style.marginLeft = '1rem';
    btn.textContent = 'Invite New Admin';
    btn.onclick = openInviteModal;
    header.appendChild(btn);
  }
});