import { Router } from 'express';
import { getDB, hashPassword, isLegacyPlaintext, verifyPassword } from '../db/database.js';

const router = Router();

router.put('/password', (req, res) => {
  const currentPassword = req.body?.current_password;
  const newPassword = req.body?.new_password;
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    return res.status(400).json({ error: 'Completa la contraseña actual y la nueva contraseña.' });
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    return res.status(400).json({ error: 'La nueva contraseña debe tener entre 8 y 128 caracteres.' });
  }

  const db = getDB();
  const user = db.prepare('SELECT password FROM users WHERE id = ?').get(req.userId);
  if (!user) return res.status(404).json({ error: 'No se encontró el usuario de la sesión.' });

  const currentMatches = verifyPassword(currentPassword, user.password)
    || (isLegacyPlaintext(user.password) && user.password === currentPassword);
  if (!currentMatches) return res.status(403).json({ error: 'La contraseña actual es incorrecta.' });
  if (currentPassword === newPassword) {
    return res.status(400).json({ error: 'La nueva contraseña debe ser diferente de la actual.' });
  }

  db.prepare("UPDATE users SET password = ? WHERE id = ?").run(hashPassword(newPassword), req.userId);
  return res.json({ changed: true });
});

export default router;
