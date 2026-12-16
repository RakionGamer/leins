let columnEnsured = false;

async function ensureMustChangePasswordColumn(sequelize) {
   if (columnEnsured) return;
   try {
      const [rows] = await sequelize.query("SHOW COLUMNS FROM users LIKE 'must_change_password'");
      if (!Array.isArray(rows) || rows.length === 0) {
         await sequelize.query(
            'ALTER TABLE users ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0'
         );
      }
      columnEnsured = true;
   } catch (err) {
      // Si ya existe por carrera concurrente, marcamos como listo
      if (String(err?.message || '').toLowerCase().includes('duplicate column')) {
         columnEnsured = true;
      }
   }
}

module.exports = { ensureMustChangePasswordColumn };
