const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const helmet = require('helmet');

const ROOT = __dirname;
const app = express();
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      "img-src": ["'self'", "data:"],
      "style-src": ["'self'", "https://fonts.googleapis.com"],
      "font-src": ["'self'", "https://fonts.gstatic.com"],
      "script-src": ["'self'", "https://cdn.jsdelivr.net"],
      "connect-src": ["'self'", "https://*.supabase.co", "wss://*.supabase.co"]
    }
  }
}));

app.get('/api/config', (req, res) => {
  const { SUPABASE_URL, SUPABASE_ANON_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return res.status(503).json({
      error: 'Supabase is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in .env.'
    });
  }

  res.set('Cache-Control', 'no-store').json({
    url: SUPABASE_URL,
    anonKey: SUPABASE_ANON_KEY
  });
});

app.get(['/', '/index.html'], (req, res) => res.sendFile(path.join(ROOT, 'index.html')));
app.get('/payment-demo.html', (req, res) => res.sendFile(path.join(ROOT, 'payment-demo.html')));
app.get('/checkout.html', (req, res) => res.sendFile(path.join(ROOT, 'checkout.html')));
app.get('/admin.html', (req, res) => {
  res.set('Cache-Control', 'no-store').sendFile(path.join(ROOT, 'admin.html'));
});
app.use('/assets', express.static(path.join(ROOT, 'assets'), { dotfiles: 'deny' }));
app.use('/style.css', express.static(path.join(ROOT, 'style.css'), { dotfiles: 'deny' }));
app.use('/app.js', express.static(path.join(ROOT, 'app.js'), { dotfiles: 'deny' }));
app.use('/portal.js', express.static(path.join(ROOT, 'portal.js'), { dotfiles: 'deny' }));
app.use('/checkout.js', express.static(path.join(ROOT, 'checkout.js'), { dotfiles: 'deny' }));
app.use('/admin.js', express.static(path.join(ROOT, 'admin.js'), { dotfiles: 'deny' }));
app.use('/auth-utils.js', express.static(path.join(ROOT, 'auth-utils.js'), { dotfiles: 'deny' }));
app.use('/cv-data.js', express.static(path.join(ROOT, 'cv-data.js'), { dotfiles: 'deny' }));
app.use('/cv-preview.js', express.static(path.join(ROOT, 'cv-preview.js'), { dotfiles: 'deny' }));
app.use('/payment-config.js', express.static(path.join(ROOT, 'payment-config.js'), { dotfiles: 'deny' }));
app.use('/payment-msisdn.js', express.static(path.join(ROOT, 'payment-msisdn.js'), { dotfiles: 'deny' }));
app.use('/payment-provider.js', express.static(path.join(ROOT, 'payment-provider.js'), { dotfiles: 'deny' }));
app.use('/payment-sim.js', express.static(path.join(ROOT, 'payment-sim.js'), { dotfiles: 'deny' }));
app.use('/payment-demo.js', express.static(path.join(ROOT, 'payment-demo.js'), { dotfiles: 'deny' }));

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => console.log(`Global Career Connect listening on port ${port}`));
}

module.exports = { app };
