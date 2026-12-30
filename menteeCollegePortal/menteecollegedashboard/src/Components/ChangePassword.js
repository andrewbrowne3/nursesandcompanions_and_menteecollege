import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import {
  Container, Paper, Box, Typography, TextField, Button, Alert,
} from '@mui/material';

const API_BASE = process.env.REACT_APP_API_URL || 'https://api.menteecollege.com';

const ChangePassword = () => {
  const navigate = useNavigate();
  const { userInfo } = useSelector((state) => state.userLogin) || {};
  const token = userInfo?.token || userInfo?.access;

  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setMsg(null);
    if (next !== confirm) { setMsg({ ok: false, text: 'New passwords do not match.' }); return; }
    if (next.length < 8) { setMsg({ ok: false, text: 'New password must be at least 8 characters.' }); return; }
    setBusy(true);
    try {
      await axios.post(
        `${API_BASE}/api/users/change-password/`,
        { current_password: current, new_password: next },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setMsg({ ok: true, text: 'Password updated successfully.' });
      setCurrent(''); setNext(''); setConfirm('');
    } catch (err) {
      setMsg({ ok: false, text: err.response?.data?.detail || 'Could not update password. Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Container maxWidth="sm" sx={{ mt: 6 }}>
      <Paper elevation={2} sx={{ p: 4 }}>
        <Typography variant="h5" gutterBottom>Change Password</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          Update the password for your account.
        </Typography>
        {msg && <Alert severity={msg.ok ? 'success' : 'error'} sx={{ mb: 2 }}>{msg.text}</Alert>}
        <Box component="form" onSubmit={submit}>
          <TextField label="Current password" type="password" fullWidth required margin="normal"
                     value={current} onChange={(e) => setCurrent(e.target.value)} />
          <TextField label="New password" type="password" fullWidth required margin="normal"
                     value={next} onChange={(e) => setNext(e.target.value)}
                     helperText="At least 8 characters." />
          <TextField label="Confirm new password" type="password" fullWidth required margin="normal"
                     value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          <Box sx={{ display: 'flex', gap: 2, mt: 3 }}>
            <Button type="submit" variant="contained" disabled={busy}>
              {busy ? 'Saving…' : 'Update password'}
            </Button>
            <Button variant="text" onClick={() => navigate(-1)}>Back</Button>
          </Box>
        </Box>
      </Paper>
    </Container>
  );
};

export default ChangePassword;
