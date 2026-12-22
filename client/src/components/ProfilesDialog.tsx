import React, { useState } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import CheckIcon from '@mui/icons-material/Check';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import type { UserProfile } from '../types';
import { api } from '../api';

const AVATAR_COLORS = ['#38bdf8', '#14b8a6', '#f59e0b', '#22c55e', '#f97316', '#06b6d4', '#ec4899'];

interface ProfilesDialogProps {
  open: boolean;
  onClose: () => void;
  profiles: UserProfile[];
  activeProfileId: string;
  onSwitchProfile: (profileId: string, pin?: string) => Promise<void>;
  onProfilesChanged: (profiles: UserProfile[]) => void;
  onNotify: (msg: string, severity?: 'success' | 'error' | 'info') => void;
}

export const ProfilesDialog: React.FC<ProfilesDialogProps> = ({
  open,
  onClose,
  profiles,
  activeProfileId,
  onSwitchProfile,
  onProfilesChanged,
  onNotify,
}) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [newPin, setNewPin] = useState('');
  const [color, setColor] = useState(AVATAR_COLORS[0]);
  const [creating, setCreating] = useState(false);

  // PIN unlock / set prompt
  const [unlockTarget, setUnlockTarget] = useState<UserProfile | null>(null);
  const [unlockPin, setUnlockPin] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [setPinTarget, setSetPinTarget] = useState<UserProfile | null>(null);
  const [pinDraft, setPinDraft] = useState('');

  const handleCreate = async () => {
    if (!name.trim()) return;
    setCreating(true);
    try {
      const { profile } = await api.createProfile({
        name: name.trim(),
        email: email.trim(),
        avatarColor: color,
        pin: newPin.trim() || undefined,
      });
      const { profiles: updated } = await api.listProfiles();
      onProfilesChanged(updated);
      setName('');
      setEmail('');
      setNewPin('');
      await onSwitchProfile(profile.id, newPin.trim() || undefined);
      onNotify(`Switched to new profile "${profile.name}"`, 'success');
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Create profile failed', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleSwitchAttempt = async (p: UserProfile) => {
    if (p.id === activeProfileId) return;
    if (p.hasPin) {
      setUnlockTarget(p);
      setUnlockPin('');
      setUnlockError('');
      return;
    }
    try {
      await onSwitchProfile(p.id);
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Switch failed', 'error');
    }
  };

  const handleConfirmUnlock = async () => {
    if (!unlockTarget) return;
    setUnlockError('');
    try {
      await onSwitchProfile(unlockTarget.id, unlockPin);
      setUnlockTarget(null);
      onClose();
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'Invalid PIN');
    }
  };

  const handleSavePin = async () => {
    if (!setPinTarget) return;
    try {
      await api.updateProfile(setPinTarget.id, { pin: pinDraft.trim() || null });
      const { profiles: updated } = await api.listProfiles();
      onProfilesChanged(updated);
      onNotify(pinDraft.trim() ? `PIN lock enabled for "${setPinTarget.name}"` : `PIN lock removed from "${setPinTarget.name}"`, 'success');
      setSetPinTarget(null);
      setPinDraft('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update PIN', 'error');
    }
  };

  const handleDelete = async (p: UserProfile) => {
    try {
      await api.deleteProfile(p.id);
      const { profiles: updated } = await api.listProfiles();
      onProfilesChanged(updated);
      if (p.id === activeProfileId && updated[0]) {
        await onSwitchProfile(updated[0].id);
      }
      onNotify(`Deleted profile "${p.name}"`, 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Cannot delete profile', 'error');
    }
  };

  return (
    <Dialog data-testid="profiles-dialog" open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>User Profiles &amp; Saved Workspaces</DialogTitle>
      <DialogContent dividers>
        <Typography variant="caption" color="text.secondary" display="block" mb={1.5}>
          Each profile stores isolated connections, open tabs, theme, draggable layout, saved queries, query parameters, history, pins, and MRT grid state in SQLite. Optional PINs use salted scrypt hashes.
        </Typography>

        <Stack spacing={0.75} mb={2.5}>
          {profiles.map((p) => {
            const active = p.id === activeProfileId;
            return (
              <Stack
                key={p.id}
                data-testid={`profile-item-${p.name}`}
                direction="row"
                alignItems="center"
                spacing={1.25}
                onClick={() => handleSwitchAttempt(p)}
                sx={{
                  p: 1,
                  borderRadius: 1,
                  border: '1px solid',
                  borderColor: active ? 'primary.main' : 'divider',
                  bgcolor: active ? 'action.selected' : 'transparent',
                  cursor: active ? 'default' : 'pointer',
                  '&:hover': { bgcolor: active ? 'action.selected' : 'action.hover' },
                }}
              >
                <Avatar sx={{ width: 32, height: 32, bgcolor: p.avatarColor, fontSize: 13, fontWeight: 700 }}>
                  {p.name.slice(0, 2).toUpperCase()}
                </Avatar>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Stack direction="row" spacing={0.5} alignItems="center">
                    <Typography variant="body2" fontWeight={600} noWrap>
                      {p.name}
                    </Typography>
                    {p.hasPin && <LockOutlinedIcon sx={{ fontSize: 13, color: 'warning.main' }} />}
                  </Stack>
                  <Typography variant="caption" color="text.secondary" noWrap>
                    {p.email || 'local workspace'}
                  </Typography>
                </Box>
                <Tooltip title={p.hasPin ? 'Change or remove PIN' : 'Set PIN lock'}>
                  <IconButton
                    data-testid={`profile-pin-btn-${p.name}`}
                    size="small"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSetPinTarget(p);
                      setPinDraft('');
                    }}
                  >
                    {p.hasPin ? <LockOutlinedIcon sx={{ fontSize: 15, color: 'warning.main' }} /> : <LockOpenOutlinedIcon sx={{ fontSize: 15 }} />}
                  </IconButton>
                </Tooltip>
                {active ? (
                  <Chip icon={<CheckIcon sx={{ fontSize: 14 }} />} label="Active" size="small" color="primary" />
                ) : (
                  <Button size="small" variant="outlined">
                    {p.hasPin ? 'Unlock' : 'Switch'}
                  </Button>
                )}
                {profiles.length > 1 && (
                  <Tooltip title="Delete profile">
                    <IconButton
                      size="small"
                      color="error"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(p);
                      }}
                    >
                      <DeleteOutlineIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Tooltip>
                )}
              </Stack>
            );
          })}
        </Stack>

        {unlockTarget && (
          <Box sx={{ p: 1.5, mb: 2, border: '1px solid', borderColor: 'warning.main', borderRadius: 1 }}>
            <Typography variant="subtitle2" gutterBottom>
              Enter PIN for <strong>{unlockTarget.name}</strong>
            </Typography>
            <Stack direction="row" spacing={1}>
              <TextField
                data-testid="unlock-pin-input"
                type="password"
                size="small"
                autoFocus
                placeholder="PIN"
                value={unlockPin}
                onChange={(e) => setUnlockPin(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleConfirmUnlock()}
              />
              <Button data-testid="unlock-pin-submit" variant="contained" onClick={handleConfirmUnlock}>
                Unlock
              </Button>
              <Button onClick={() => setUnlockTarget(null)}>Cancel</Button>
            </Stack>
            {unlockError && <Alert severity="error" sx={{ mt: 1, py: 0 }}>{unlockError}</Alert>}
          </Box>
        )}

        {setPinTarget && (
          <Box sx={{ p: 1.5, mb: 2, border: '1px solid', borderColor: 'primary.main', borderRadius: 1 }}>
            <Typography variant="subtitle2" gutterBottom>
              {setPinTarget.hasPin ? `Update/Remove PIN for ${setPinTarget.name}` : `Set PIN for ${setPinTarget.name}`}
            </Typography>
            <Stack direction="row" spacing={1}>
              <TextField
                data-testid="set-pin-input"
                type="password"
                size="small"
                autoFocus
                placeholder="New PIN (blank removes lock)"
                value={pinDraft}
                onChange={(e) => setPinDraft(e.target.value)}
              />
              <Button data-testid="set-pin-submit" variant="contained" onClick={handleSavePin}>
                Save PIN
              </Button>
              <Button onClick={() => setSetPinTarget(null)}>Cancel</Button>
            </Stack>
          </Box>
        )}

        <Typography variant="subtitle2" fontWeight={700} gutterBottom>
          Create New Profile
        </Typography>
        <Stack spacing={1.25}>
          <Stack direction="row" spacing={1}>
            <TextField data-testid="new-profile-name-input" label="Profile Name" fullWidth value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Analytics Lead" />
            <TextField data-testid="new-profile-email-input" label="Email (optional)" fullWidth value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.dev" />
            <TextField data-testid="new-profile-pin-input" label="PIN (optional)" type="password" value={newPin} onChange={(e) => setNewPin(e.target.value)} sx={{ width: 130 }} />
          </Stack>
          <Stack direction="row" alignItems="center" justifyContent="space-between">
            <Stack direction="row" spacing={0.75} alignItems="center">
              <Typography variant="caption" color="text.secondary">Color:</Typography>
              {AVATAR_COLORS.map((c) => (
                <Box
                  key={c}
                  onClick={() => setColor(c)}
                  sx={{
                    width: 20,
                    height: 20,
                    borderRadius: '50%',
                    bgcolor: c,
                    cursor: 'pointer',
                    border: color === c ? '2px solid white' : '2px solid transparent',
                    boxShadow: color === c ? '0 0 0 2px #38bdf8' : 'none',
                  }}
                />
              ))}
            </Stack>
            <Button data-testid="create-profile-submit" variant="contained" startIcon={<AddIcon />} disabled={!name.trim() || creating} onClick={handleCreate}>
              Create &amp; Switch
            </Button>
          </Stack>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
};
