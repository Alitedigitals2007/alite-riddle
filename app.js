const express = require('express');
const http = require('http');
const crypto = require('crypto');
const { Pool } = require('pg');
require('dotenv').config();

const app = express();
const server = http.createServer(app);

// Validate required environment variables
const requiredEnv = ['DATABASE_URL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_CALLBACK_URL', 'ADMIN_PASSWORD'];
const missingEnv = requiredEnv.filter(k => !process.env[k]);
if (missingEnv.length > 0) {
    console.error('❌ Missing required environment variables:', missingEnv.join(', '));
    console.error('   Create a .env file or set them in your hosting provider.');
}

// 1. NEON DATABASE CONNECTION
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Initialize DB tables + seed default riddles if empty
async function initializeDB() {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                username VARCHAR(255) NOT NULL,
                email VARCHAR(255) UNIQUE NOT NULL,
                current_level INTEGER DEFAULT 1,
                points INTEGER DEFAULT 0,
                exp INTEGER DEFAULT 0,
                created_at TIMESTAMP DEFAULT NOW()
            )
        `);
        // Wallet column for XP -> money conversion
        await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS coins INTEGER DEFAULT 0');
        // Last twist column so the same twist never repeats on the next round
        await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS last_twist TEXT');

        await pool.query(`
            CREATE TABLE IF NOT EXISTS riddles (
                id SERIAL PRIMARY KEY,
                question TEXT NOT NULL,
                option_a TEXT NOT NULL,
                option_b TEXT NOT NULL,
                option_c TEXT NOT NULL,
                option_d TEXT NOT NULL,
                answer VARCHAR(10) NOT NULL,
                created_at TIMESTAMP DEFAULT NOW()
            )
        `);

        const count = await pool.query('SELECT COUNT(*) FROM riddles');
        if (parseInt(count.rows[0].count) === 0) {
            const defaultRiddles = [
                { question: "What has keys but can't open locks?", option_a: "Piano", option_b: "Keyboard", option_c: "Door", option_d: "Car", answer: "A" },
                { question: "What has to be broken before you can use it?", option_a: "Egg", option_b: "Nut", option_c: "Code", option_d: "Lock", answer: "A" },
                { question: "What gets wetter the more it dries?", option_a: "Towel", option_b: "Sponge", option_c: "Rain", option_d: "River", answer: "A" },
                { question: "What has a head and a tail but no body?", option_a: "Coin", option_b: "Snake", option_c: "Worm", option_d: "River", answer: "A" },
                { question: "What month has 28 days?", option_a: "February", option_b: "All of them", option_c: "December", option_d: "April", answer: "B" },
                { question: "What has a neck but no head?", option_a: "Bottle", option_b: "Guitar", option_c: "Shirt", option_d: "All of the above", answer: "D" },
                { question: "The more of this there is, the less you see.", option_a: "Darkness", option_b: "Light", option_c: "Fog", option_d: "Smoke", answer: "A" },
                { question: "What has hands but cannot clap?", option_a: "Clock", option_b: "Statue", option_c: "Robot", option_d: "Person", answer: "A" },
                { question: "What goes up but never comes down?", option_a: "Age", option_b: "Balloon", option_c: "Helium", option_d: "Smoke", answer: "A" },
                { question: "What has cities, but no houses; mountains, but no trees; and water, but no fish?", option_a: "Map", option_b: "Planet", option_c: "Globe", option_d: "Picture", answer: "A" },
                { question: "What has a ring but no finger?", option_a: "Telephone", option_b: "Tree", option_c: "Box", option_d: "Door", answer: "A" },
                { question: "What has an eye but cannot see?", option_a: "Needle", option_b: "Storm", option_c: "Potato", option_d: "Bag", answer: "A" },
                { question: "What belongs to you but others use it more than you?", option_a: "Your name", option_b: "Your phone", option_c: "Your car", option_d: "Your key", answer: "A" },
                { question: "What is full of holes but still holds water?", option_a: "Sponge", option_b: "Bucket", option_c: "Net", option_d: "Cup", answer: "A" },
                { question: "What has a bottom at the top?", option_a: "Your legs", option_b: "A cup", option_c: "A box", option_d: "A hat", answer: "A" },
                { question: "What can travel around the world while staying in a corner?", option_a: "A stamp", option_b: "A coin", option_c: "A card", option_d: "A letter", answer: "A" },
                { question: "What has many needles but doesn't sew?", option_a: "A pine tree", option_b: "A clock", option_c: "A porcupine", option_d: "A cactus", answer: "B" },
                { question: "What can you catch but not throw?", option_a: "A cold", option_b: "A ball", option_c: "A fish", option_d: "A frisbee", answer: "A" },
                { question: "What has a face but no eyes, nose, or mouth?", option_a: "A clock", option_b: "A balloon", option_c: "A rock", option_d: "A cloud", answer: "A" },
                { question: "What is always coming but never arrives?", option_a: "Tomorrow", option_b: "The bus", option_c: "The mail", option_d: "The train", answer: "A" },
                { question: "What has a neck but no head, and wears a cap?", option_a: "A bottle", option_b: "A guitar", option_c: "A shirt", option_d: "A lamp", answer: "A" },
                { question: "What is so fragile that saying its name breaks it?", option_a: "Silence", option_b: "Glass", option_c: "Ice", option_d: "A promise", answer: "A" },
                { question: "What has a heart that doesn't beat?", option_a: "An artichoke", option_b: "A statue", option_c: "A robot", option_d: "A clock", answer: "A" },
                { question: "What runs but never walks, has a mouth but never talks?", option_a: "A river", option_b: "A clock", option_c: "A car", option_d: "A train", answer: "A" },
                { question: "What has one eye but cannot see?", option_a: "A needle", option_b: "A potato", option_c: "A storm", option_d: "A bag", answer: "A" },
                { question: "What gets bigger the more you take away from it?", option_a: "A hole", option_b: "A pile", option_c: "A shadow", option_d: "A bag", answer: "A" },
                { question: "What has four wheels and flies?", option_a: "A garbage truck", option_b: "A car", option_c: "A bus", option_d: "A plane", answer: "A" },
                { question: "What has a tail but no body?", option_a: "A coin", option_b: "A kite", option_c: "A comet", option_d: "A shirt", answer: "A" },
                { question: "What can fill an entire room without taking up space?", option_a: "Light", option_b: "Air", option_c: "Sound", option_d: "All of the above", answer: "D" },
                { question: "What has a bark but no bite?", option_a: "A tree", option_b: "A dog", option_c: "A seal", option_d: "A fox", answer: "A" },
                { question: "What is always in front of you but can't be seen?", option_a: "The future", option_b: "The past", option_c: "A wall", option_d: "A mirror", answer: "A" },
                { question: "What has a head, a foot, and four legs?", option_a: "A bed", option_b: "A table", option_c: "A chair", option_d: "A sofa", answer: "A" },
                { question: "What can you hold in your right hand but never in your left hand?", option_a: "Your left hand", option_b: "Your right elbow", option_c: "A coin", option_d: "A pen", answer: "A" },
                { question: "What has keys but no locks, and space but no room?", option_a: "A keyboard", option_b: "A piano", option_c: "A computer", option_d: "A phone", answer: "A" },
                { question: "What has a thumb and four fingers but is not alive?", option_a: "A glove", option_b: "A puppet", option_c: "A robot", option_d: "A statue", answer: "A" },
                { question: "What goes up and down but doesn't move?", option_a: "A staircase", option_b: "An elevator", option_c: "A road", option_d: "A mountain", answer: "A" },
                { question: "What is black when you buy it, red when you use it, and gray when you throw it away?", option_a: "Charcoal", option_b: "Wood", option_c: "Paper", option_d: "Metal", answer: "A" },
                { question: "What has many keys but can't open a single door?", option_a: "A piano", option_b: "A keyboard", option_c: "A keychain", option_d: "A map", answer: "A" },
                { question: "What is so light that even the strongest person can't hold it for more than 5 minutes?", option_a: "Your breath", option_b: "A feather", option_c: "A bubble", option_d: "A cloud", answer: "A" },
                { question: "What has a head and a tail but no arms or legs?", option_a: "A coin", option_b: "A snake", option_c: "A river", option_d: "A comet", answer: "A" },
                { question: "What is always hungry and must always be fed, but if you give it water it dies?", option_a: "Fire", option_b: "A plant", option_c: "A baby", option_d: "A car", answer: "A" },
                { question: "What has a spine but no bones?", option_a: "A book", option_b: "A cactus", option_c: "A fish", option_d: "A snake", answer: "A" },
                { question: "What can be cracked, made, told, and played?", option_a: "A joke", option_b: "A game", option_c: "A code", option_d: "A song", answer: "A" },
                { question: "What has no beginning, no end, and nothing in the middle?", option_a: "A circle", option_b: "A ring", option_c: "A donut", option_d: "All of the above", answer: "D" },
                { question: "What has a head and a tail but no body?", option_a: "A coin", option_b: "A snake", option_c: "A river", option_d: "A comet", answer: "A" },
                { question: "What is easy to get into but hard to get out of?", option_a: "Trouble", option_b: "A car", option_c: "A bed", option_d: "A house", answer: "A" },
                { question: "What can run but never walks, has a bed but never sleeps, and has a mouth but never talks?", option_a: "A river", option_b: "A train", option_c: "A car", option_d: "A clock", answer: "A" },
                { question: "What has a thousand needles but does not sew?", option_a: "A porcupine", option_b: "A clock", option_c: "A cactus", option_d: "A pine tree", answer: "B" },
                { question: "What has a tongue but cannot talk, and a sole but cannot walk?", option_a: "A shoe", option_b: "A snake", option_c: "A bell", option_d: "A clock", answer: "A" },
                { question: "What goes through cities and fields but never moves?", option_a: "A road", option_b: "A river", option_c: "A train", option_d: "A map", answer: "A" },
                { question: "What can be broken but never held?", option_a: "A promise", option_b: "A record", option_c: "A heart", option_d: "A streak", answer: "A" },
                { question: "What has no voice but can still tell you stories?", option_a: "A book", option_b: "A tree", option_c: "A rock", option_d: "A cloud", answer: "A" },
                { question: "What has teeth but cannot bite?", option_a: "A comb", option_b: "A saw", option_c: "A zipper", option_d: "A gear", answer: "A" },
                { question: "What gets smaller every time you take a bath?", option_a: "A bar of soap", option_b: "A towel", option_c: "A sponge", option_d: "Your skin", answer: "A" },
                { question: "What has a bark but no bite, and leaves but never moves?", option_a: "A tree", option_b: "A dog", option_c: "A book", option_d: "A car", answer: "A" },
                { question: "What is full of holes but can still hold a lot of weight?", option_a: "A sponge", option_b: "A net", option_c: "A cheese", option_d: "A bucket", answer: "C" },
                { question: "What has one head, one foot, and four legs?", option_a: "A bed", option_b: "A table", option_c: "A chair", option_d: "A sofa", answer: "A" }
            ];
            for (const r of defaultRiddles) {
                await pool.query(
                    'INSERT INTO riddles (question, option_a, option_b, option_c, option_d, answer) VALUES ($1, $2, $3, $4, $5, $6)',
                    [r.question, r.option_a, r.option_b, r.option_c, r.option_d, r.answer]
                );
            }
            console.log(`🌱 Seeded ${defaultRiddles.length} default riddles`);
        }
        console.log("✅ Database initialized");
    } catch (err) {
        console.error("❌ Database initialization failed:", err.message);
    }
}

initializeDB();

// 2. MIDDLEWARE & SETTINGS
app.set('view engine', 'ejs');
// Trust hosting proxy (Vercel/Render/etc.) so req.secure is true behind HTTPS termination
app.set('trust proxy', 1);
app.use(express.static('public'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Expose Google Analytics tracking ID to all views
let globalGaTrackingId = process.env.GA_TRACKING_ID || null;
app.use((req, res, next) => {
    res.locals.gaTrackingId = (req.session && req.session.gaTrackingId) || globalGaTrackingId || process.env.GA_TRACKING_ID || null;
    next();
});

// --- SESSION & PASSPORT MUST BE SET UP BEFORE ALL ROUTES ---
const session = require('express-session');
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;

// Persistent session store in Postgres so logins survive serverless cold starts
// (default express-session MemoryStore loses sessions between Vercel invocations)
class PostgresSessionStore extends session.Store {
    constructor(pool) {
        super();
        this.pool = pool;
        // Create table with retries for concurrent cold starts (Postgres has a tiny race with IF NOT EXISTS)
        this.ready = (async () => {
            for (let attempt = 0; attempt < 3; attempt++) {
                try {
                    await this.pool.query(`
                        CREATE TABLE IF NOT EXISTS user_sessions (
                            sid VARCHAR NOT NULL PRIMARY KEY,
                            sess JSON NOT NULL,
                            expire TIMESTAMP(6) NOT NULL
                        )
                    `);
                    await this.pool.query('CREATE INDEX IF NOT EXISTS idx_user_sessions_expire ON user_sessions (expire)');
                    return;
                } catch (err) {
                    if (attempt === 2) console.error('Session table init failed:', err.message);
                    else await new Promise(r => setTimeout(r, 300));
                }
            }
        })();
    }
    async get(sid, cb) {
        try {
            await this.ready;
            const res = await this.pool.query(
                'SELECT sess, expire FROM user_sessions WHERE sid = $1',
                [sid]
            );
            if (res.rows.length === 0) return cb(null, null);
            const row = res.rows[0];
            if (new Date(row.expire).getTime() <= Date.now()) {
                await this.pool.query('DELETE FROM user_sessions WHERE sid = $1', [sid]);
                return cb(null, null);
            }
            const sess = typeof row.sess === 'string' ? JSON.parse(row.sess) : row.sess;
            cb(null, sess);
        } catch (err) {
            cb(err);
        }
    }
    async set(sid, sess, cb) {
        try {
            await this.ready;
            const expire = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
            await this.pool.query(
                `INSERT INTO user_sessions (sid, sess, expire) VALUES ($1, $2, $3)
                 ON CONFLICT (sid) DO UPDATE SET sess = EXCLUDED.sess, expire = EXCLUDED.expire`,
                [sid, JSON.stringify(sess), expire]
            );
            cb && cb(null);
        } catch (err) {
            cb && cb(err);
        }
    }
    async destroy(sid, cb) {
        try {
            await this.ready;
            await this.pool.query('DELETE FROM user_sessions WHERE sid = $1', [sid]);
            cb && cb(null);
        } catch (err) {
            cb && cb(err);
        }
    }
    async touch(sid, sess, cb) {
        try {
            await this.ready;
            const expire = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
            await this.pool.query('UPDATE user_sessions SET expire = $1 WHERE sid = $2', [expire, sid]);
            cb && cb(null);
        } catch (err) {
            cb && cb(err);
        }
    }
}

app.use(session({
    store: new PostgresSessionStore(pool),
    secret: process.env.SESSION_SECRET || 'alite_secret_key',
    resave: false,
    saveUninitialized: false,
    proxy: true,
    cookie: {
        secure: process.env.NODE_ENV === 'production' || process.env.VERCEL === '1',
        sameSite: 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
        httpOnly: true
    }
}));

app.use(passport.initialize());
app.use(passport.session());

// Override GA tracking ID with admin-saved session/global value if present
app.use((req, res, next) => {
    if (req.session && req.session.gaTrackingId) {
        res.locals.gaTrackingId = req.session.gaTrackingId;
    } else if (globalGaTrackingId) {
        res.locals.gaTrackingId = globalGaTrackingId;
    }
    next();
});

// 3. ROUTES

// Home Page
app.get('/', (req, res) => {
    res.render('home'); 
});

// Admin Page (For later)
// Updated Admin Route with Stats - Password is the only gate
app.get('/admin', isAdmin, async (req, res) => {
    try {
        const questionCount = await pool.query('SELECT COUNT(*) FROM riddles');
        const userCount = await pool.query('SELECT COUNT(*) FROM users'); // Assumes you have a users table
        
        res.render('admin', { 
            questions: questionCount.rows[0].count, 
            users: userCount.rows[0].count,
            error: null 
        });
    } catch (err) {
        res.render('admin', { questions: 0, users: 0, error: "Database Connection Error" });
    }
});

// Admin Import Logic (POST)
app.post('/admin/import', isAdmin, async (req, res) => {
    const { riddles } = req.body; // Expecting an array of riddles
    if (!Array.isArray(riddles) || riddles.length === 0) {
        return res.status(400).json({ success: false, error: "Please provide a non-empty array of riddles" });
    }

    const normalized = riddles.map(r => {
        const ans = String(r.answer || "").trim().toUpperCase().charAt(0);
        if (!/^[ABCD]$/.test(ans)) {
            throw new Error(`Invalid answer "${r.answer}" for question: ${r.question}. Answer must be A, B, C, or D.`);
        }
        return {
            question: r.question || "",
            option_a: r.option_a || "",
            option_b: r.option_b || "",
            option_c: r.option_c || "",
            option_d: r.option_d || "",
            answer: ans
        };
    });

    try {
        for (let r of normalized) {
            await pool.query(
                'INSERT INTO riddles (question, option_a, option_b, option_c, option_d, answer) VALUES ($1, $2, $3, $4, $5, $6)',
                [r.question, r.option_a, r.option_b, r.option_c, r.option_d, r.answer]
            );
        }
        res.json({ success: true, message: `${normalized.length} riddles imported!` });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Sign In Route
app.get('/signin', (req, res) => {
    res.render('signin', { signinError: req.query.error === 'google_oauth_not_configured' ? 'Google OAuth is not configured on the server. Please set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.' : null });
});

// How to Play
app.get('/how', (req, res) => {
    res.render('how', { user: req.user || null });
});

// 2. Google Strategy
passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL: process.env.GOOGLE_CALLBACK_URL,
    proxy: true
  },
  async (accessToken, refreshToken, profile, done) => {
    try {
        // Here we check if user exists in your Neon 'users' table
        const res = await pool.query('SELECT * FROM users WHERE email = $1', [profile.emails[0].value]);
        
        let user = res.rows[0];
        if (!user) {
            // Create user if they don't exist
            const newUser = await pool.query(
                'INSERT INTO users (username, email) VALUES ($1, $2) RETURNING *',
                [profile.displayName, profile.emails[0].value]
            );
            user = newUser.rows[0];
        }
        return done(null, user);
    } catch (err) {
        return done(err, null);
    }
  }
));

passport.serializeUser((user, done) => done(null, user.id));
passport.deserializeUser(async (id, done) => {
    try {
        const res = await pool.query('SELECT * FROM users WHERE id = $1', [id]);
        if (res.rows.length === 0) {
            return done(null, false);
        }
        done(null, res.rows[0]);
    } catch (err) {
        return done(err, null);
    }
});

// 1. This sends the user to Google
app.get('/auth/google', (req, res, next) => {
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
        return res.redirect('/signin?error=google_oauth_not_configured');
    }
    passport.authenticate('google', { scope: ['profile', 'email'] })(req, res, next);
});

// 2. This is where Google sends the user back
app.get('/auth/google/callback', 
    passport.authenticate('google', { failureRedirect: '/signin' }),
    (req, res) => {
        res.redirect('/dashboard'); 
    }
);

// Logout
app.get('/logout', (req, res) => {
    req.logout(() => {
        res.redirect('/');
    });
});

// 1. Protection Middleware (Must be defined before the routes)
function isLoggedIn(req, res, next) {
    if (req.isAuthenticated()) {
        return next();
    }
    res.redirect('/signin');
}

// --- Admin auth helpers (signed cookie so login survives serverless session resets) ---
const ADMIN_COOKIE = 'alite_admin';

function getAdminSecret() {
    return process.env.ADMIN_PASSWORD || process.env.SESSION_SECRET || 'alite_admin_secret';
}
function createAdminToken() {
    const payload = String(Date.now() + 24 * 60 * 60 * 1000); // 24h expiry
    const sig = crypto.createHmac('sha256', getAdminSecret()).update(payload).digest('hex');
    return `${payload}.${sig}`;
}
function verifyAdminToken(token) {
    if (!token || !token.includes('.')) return false;
    const [payload, sig] = token.split('.');
    const expected = crypto.createHmac('sha256', getAdminSecret()).update(payload).digest('hex');
    if (!sig || sig.length !== expected.length) return false;
    try {
        if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
    } catch (e) { return false; }
    return Number(payload) > Date.now();
}
function getCookie(req, name) {
    const raw = req.headers.cookie || '';
    for (const part of raw.split(';')) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        if (part.slice(0, idx).trim() === name) {
            try { return decodeURIComponent(part.slice(idx + 1).trim()); } catch (e) { return part.slice(idx + 1).trim(); }
        }
    }
    return null;
}
function adminCookieHeader(token, maxAgeSec) {
    const secure = (process.env.VERCEL || process.env.NODE_ENV === 'production') ? '; Secure' : '';
    return `${ADMIN_COOKIE}=${token}; HttpOnly; Path=/; Max-Age=${maxAgeSec}; SameSite=Lax${secure}`;
}

// Admin protection middleware - shows lock screen if not authenticated
function isAdmin(req, res, next) {
    const hasSession = req.session && req.session.isAdmin;
    const hasCookie = verifyAdminToken(getCookie(req, ADMIN_COOKIE));
    if (hasSession || hasCookie) {
        return next();
    }
    // Admin page itself: render with lock screen visible
    if (req.method === 'GET' && req.path === '/admin') {
        return res.render('admin', { 
            questions: 0, 
            users: 0, 
            error: null,
            locked: true 
        });
    }
    // API endpoints: return JSON so the frontend can report it properly
    return res.status(401).json({ success: false, error: "Admin login required. Please unlock the admin panel again." });
}

// Twist logo/emoji map (shown in-game instead of a text explanation)
const TWIST_EMOJI = {
    boss: '👹', liar: '🤥', double: '💀', timeThief: '⏱️', mirror: '🪞', glitch: '🌀',
    amnesia: '🧠', switch: '🔀', reshuffle: '🃏', removePoints: '💸', bonusRound: '🎰',
    freeze: '❄️', reveal: '🔍', fakeTimer: '⏳', doubleAgent: '🕵️', shapeshifter: '👾',
    lastChance: '☠️', blackout: '🌑', blur: '🌫️', heartbeat: '💓', possessed: '👻',
    darkness: '🌚', goldenQuestion: '✨', lightningRound: '⚡', mysteryBox: '🎁',
    suddenDeath: '💥', timeBank: '🏦', twoHeaded: '🐉', jackpot: '🎉'
};

const RANDOM_TWISTS = [
    // original twists
    'timeThief', 'mirror', 'glitch', 'amnesia', 'switch',
    'reshuffle', 'removePoints', 'bonusRound', 'freeze', 'reveal',
    // new twists
    'fakeTimer', 'doubleAgent', 'shapeshifter', 'lastChance', 'blackout',
    'blur', 'heartbeat', 'possessed', 'darkness', 'goldenQuestion',
    'lightningRound', 'mysteryBox', 'suddenDeath', 'timeBank',
    'twoHeaded', 'jackpot'
];

// Plot Twist Assignment — most rounds (~65%) have no twist; never repeats the last round's twist
function assignTwist(levelNum, excludeTwist) {
    const level = parseInt(levelNum) || 1;

    // Most rounds have no twist at all
    if (Math.random() < 0.65) return null;

    // Milestone levels can bias toward their special twist (50% chance)
    let candidates = RANDOM_TWISTS.slice();
    let special = null;
    if (level % 10 === 0) special = 'boss';
    else if (level % 7 === 0) special = 'liar';
    else if (level % 5 === 0) special = 'double';

    if (special && Math.random() < 0.5) {
        candidates = [special];
    }

    // Never repeat the previous round's twist
    if (excludeTwist && excludeTwist !== 'none') {
        const filtered = candidates.filter(t => t !== excludeTwist);
        if (filtered.length > 0) {
            candidates = filtered;
        } else {
            candidates = RANDOM_TWISTS.filter(t => t !== excludeTwist);
        }
    }

    return candidates[Math.floor(Math.random() * candidates.length)];
}

// Admin login
app.post('/admin/login', (req, res) => {
    const { password } = req.body;
    if (password === process.env.ADMIN_PASSWORD) {
        req.session.isAdmin = true;
        res.setHeader('Set-Cookie', adminCookieHeader(createAdminToken(), 86400));
        return res.json({ success: true });
    }
    res.status(401).json({ success: false, error: "Invalid admin password" });
});

// Admin logout
app.get('/admin/logout', (req, res) => {
    req.session.isAdmin = null;
    res.setHeader('Set-Cookie', `${ADMIN_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`);
    res.redirect('/');
});

app.get('/dashboard', isLoggedIn, async (req, res) => {
    try {
        // 1. Fetch Top 10 Players (Ranked by Level, then Points)
        const leaderRes = await pool.query(
            'SELECT username, current_level, points FROM users ORDER BY current_level DESC, points DESC LIMIT 10'
        );

        // 2. Calculate User's Global Rank
        const rankRes = await pool.query(
            'SELECT COUNT(*) + 1 as rank FROM users WHERE current_level > $1 OR (current_level = $1 AND points > $2)',
            [req.user.current_level, req.user.points]
        );

        // 3. Get total riddles count for the "Available" stat
        const totalRiddles = await pool.query('SELECT COUNT(*) FROM riddles');

        // 4. Check if rank dropped (the number got bigger)
        let rankAlert = false;
        if (req.session.lastRank && rankRes.rows[0].rank > req.session.lastRank) {
            rankAlert = true;
        }
        req.session.lastRank = rankRes.rows[0].rank;

        res.render('dashboard', {
            user: req.user,
            leaders: leaderRes.rows,
            rank: rankRes.rows[0].rank,
            totalRiddles: totalRiddles.rows[0].count,
            rankAlert: rankAlert
        });
    } catch (err) {
        console.error(err);
        res.status(500).send("Server Error");
    }
});
app.get('/leaderboard', async (req, res) => {
    if (!req.isAuthenticated()) return res.redirect('/signin');

    try {
        // 1. Get the Top 50 players 
        // Logic: Highest Level first, then highest POINTS as a tie-breaker
        const leadersResult = await pool.query(`
            SELECT username, current_level, points, exp 
            FROM users 
            ORDER BY current_level DESC, points DESC, exp DESC 
            LIMIT 50
        `);

        // 2. Calculate the logged-in user's exact rank
        // We count everyone who has a higher level OR (same level AND more points)
        const rankResult = await pool.query(`
            SELECT COUNT(*) + 1 AS rank 
            FROM users 
            WHERE current_level > $1 
            OR (current_level = $1 AND points > $2)
        `, [req.user.current_level, req.user.points || 0]);

        const userRank = rankResult.rows[0].rank;

        res.render('leaderboard', {
            user: req.user,
            leaders: leadersResult.rows,
            userRank: parseInt(userRank)
        });
    } catch (err) {
        console.error("Leaderboard Route Error:", err);
        res.redirect('/dashboard');
    }
});

// --- 1. SOLO GAME ROUTE ---
app.get('/solo', isLoggedIn, async (req, res) => {
    try {
        // 1. Determine which level is being played (from map click, else current level)
        const userLevel = req.user.current_level || 1;
        const playingLevel = req.session.playing_level || userLevel;

        // 2. Manage the session index (which question out of 10)
        if (req.session.current_q_index === undefined) {
            req.session.current_q_index = 0;
        }

        // 3. Assign twist once per level (never repeat the previous round's twist)
        if (req.session.activeTwist == null) {
            const prevTwist = req.session.lastTwist || req.user.last_twist || null;
            req.session.activeTwist = assignTwist(playingLevel, prevTwist) || 'none';
            req.session.lastTwist = req.session.activeTwist;
            req.session.twistStrikes = 0;
            req.session.timePenalty = 0;
            // New round — reset held points/XP
            req.session.pendingPoints = 0;
            req.session.pendingXP = 0;
            if (req.session.activeTwist !== 'none') {
                try {
                    await pool.query('UPDATE users SET last_twist = $1 WHERE id = $2', [req.session.activeTwist, req.user.id]);
                } catch (e) { /* non-fatal */ }
            }
        }

        // 4. Prepare the 10 riddle IDs for this level once (no repeats)
        if (req.session.levelRiddleIds == null) {
            let idsRes;
            if (req.session.activeTwist === 'switch') {
                // Switch: 10 random DISTINCT riddles from the whole pool
                idsRes = await pool.query('SELECT id FROM riddles ORDER BY RANDOM() LIMIT 10');
            } else {
                const offset = (playingLevel - 1) * 10;
                idsRes = await pool.query(
                    'SELECT id FROM riddles ORDER BY id ASC LIMIT 10 OFFSET $1', [offset]
                );
            }
            req.session.levelRiddleIds = idsRes.rows.map(r => r.id);
            // Golden Question: pick one random golden question for this level
            if (req.session.activeTwist === 'goldenQuestion' && req.session.levelRiddleIds.length > 0) {
                req.session.goldenIndex = Math.floor(Math.random() * req.session.levelRiddleIds.length);
            } else {
                req.session.goldenIndex = null;
            }
        }

        const qIdx = req.session.current_q_index;
        const riddleIds = req.session.levelRiddleIds;
        const isTwoHeaded = req.session.activeTwist === 'twoHeaded';

        // 5. Pick the riddle(s) for the current question index
        let riddle = null;
        let twoHeadedRiddles = null;

        if (isTwoHeaded) {
            const idA = riddleIds[qIdx];
            const idB = riddleIds[qIdx + 1];
            const idsToFetch = [idA, idB].filter(Boolean);
            if (idsToFetch.length) {
                const rowsRes = await pool.query('SELECT * FROM riddles WHERE id = ANY($1::int[])', [idsToFetch]);
                twoHeadedRiddles = idsToFetch.map(id => rowsRes.rows.find(r => r.id === id)).filter(Boolean);
            } else {
                twoHeadedRiddles = [];
            }
            riddle = twoHeadedRiddles[0] || null;
        } else {
            const riddleId = riddleIds[qIdx];
            if (riddleId) {
                const riddleRes = await pool.query('SELECT * FROM riddles WHERE id = $1', [riddleId]);
                riddle = riddleRes.rows[0] || null;
            }
        }

        if (!riddle) {
            return res.send(`<html><body style="font-family:sans-serif;text-align:center;padding:4rem"><h1>🎉 Congratulations!</h1><p>You've finished all available levels.</p><a href="/level-map">← Back to Map</a></body></html>`);
        }

        // Liar twist: pick a random wrong answer to mark as "TRUST ME"
        let liarOption = null;
        if (req.session.activeTwist === 'liar') {
            const options = ['A', 'B', 'C', 'D'];
            const correct = riddle.answer;
            const wrongOptions = options.filter(o => o !== correct);
            liarOption = wrongOptions[Math.floor(Math.random() * wrongOptions.length)];
        }

        // Reveal twist: hide one wrong option
        let revealOption = null;
        if (req.session.activeTwist === 'reveal') {
            const options = ['A', 'B', 'C', 'D'];
            const correct = riddle.answer;
            const wrongOptions = options.filter(o => o !== correct);
            revealOption = wrongOptions[Math.floor(Math.random() * wrongOptions.length)];
        }

        // Reshuffle twist: regenerate option order on each render
        let optionOrder = ['A', 'B', 'C', 'D'];
        if (req.session.activeTwist === 'reshuffle') {
            optionOrder = ['A', 'B', 'C', 'D'];
            for (let i = optionOrder.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [optionOrder[i], optionOrder[j]] = [optionOrder[j], optionOrder[i]];
            }
        }

        // Time limit: lightning round = 5s, otherwise 15s adjusted by penalties/bonuses
        let timeLimit = req.session.activeTwist === 'lightningRound' ? 8 : 15;
        timeLimit -= (req.session.timePenalty || 0);
        timeLimit += (req.session.timeBonus || 0);
        req.session.timeBonus = 0; // Time Bank bonus is for this question only
        timeLimit = Math.max(timeLimit, 3);

        // Golden question check
        const isGolden = req.session.activeTwist === 'goldenQuestion' && req.session.goldenIndex === qIdx;

        // Progress numbers
        let qNumber, totalQuestions;
        if (isTwoHeaded) {
            qNumber = Math.floor(qIdx / 2) + 1;
            totalQuestions = Math.ceil(riddleIds.length / 2);
        } else {
            qNumber = qIdx + 1;
            totalQuestions = riddleIds.length;
        }

        // Hint state
        const hintUsed = req.session.hintUsedIdx === qIdx;

        // 6. Render with twist data
        res.render('solo', { 
            riddle, 
            twoHeadedRiddles,
            user: req.user,
            qNumber,
            totalQuestions,
            activeTwist: req.session.activeTwist,
            hasTwist: !!(req.session.activeTwist && req.session.activeTwist !== 'none'),
            twistEmoji: TWIST_EMOJI[req.session.activeTwist] || '🎭',
            liarOption,
            revealOption,
            optionOrder,
            timePenalty: req.session.timePenalty || 0,
            twistStrikes: req.session.twistStrikes || 0,
            streak: req.session.streak || 0,
            timeLimit,
            isGolden,
            hintUsed
        });

    } catch (err) {
        console.error("Solo Route Error:", err);
        res.redirect('/level-map');
    }
});
// --- 2. LEVEL MAP ROUTE ---
app.get('/level-map', isLoggedIn, async (req, res) => {
    try {
        // Each level has 10 riddles — compute how many full/partial levels exist
        const riddleCount = await pool.query('SELECT COUNT(*) FROM riddles');
        const count = parseInt(riddleCount.rows[0].count) || 0;
        const totalLevels = Math.max(1, Math.ceil(count / 10));
        res.render('level-map', { 
            user: req.user, 
            totalLevels: totalLevels 
        });
    } catch (err) {
        res.render('level-map', { user: req.user, totalLevels: 1 });
    }
});

app.get('/start-level/:id', isLoggedIn, async (req, res) => {
    // 1. Reset the level progress counters
    const levelId = parseInt(req.params.id) || 1;
    req.session.current_q_index = 0;
    req.session.correct_count = 0;
    req.session.streak = 0;
    req.session.playing_level = levelId;
    // 2. Assign a plot twist for this level (never repeat the previous round's twist)
    const prevTwist = req.session.lastTwist || req.user.last_twist || null;
    req.session.activeTwist = assignTwist(levelId, prevTwist) || 'none';
    req.session.lastTwist = req.session.activeTwist;
    if (req.session.activeTwist !== 'none') {
        try {
            await pool.query('UPDATE users SET last_twist = $1 WHERE id = $2', [req.session.activeTwist, req.user.id]);
        } catch (e) { /* non-fatal */ }
    }
    req.session.twistStrikes = 0;
    req.session.timePenalty = 0;
    req.session.timeBonus = 0;
    req.session.goldenIndex = null;
    req.session.hintUsedIdx = null;
    // Reset held points/XP for the new level
    req.session.pendingPoints = 0;
    req.session.pendingXP = 0;
    // 3. Clear prepared riddle list so the level starts fresh (no repeats)
    req.session.levelRiddleIds = null;
    
    // 4. Take them to the game
    res.redirect('/solo');
});
app.post('/check-answer', isLoggedIn, async (req, res) => {
    const { riddleId, selectedOption } = req.body;
    
    // Initialize counters if they don't exist
    if (req.session.correct_count === undefined) req.session.correct_count = 0;
    if (req.session.streak === undefined) req.session.streak = 0;

    try {
        const result = await pool.query('SELECT answer FROM riddles WHERE id = $1', [riddleId]);
        const dbAns = String(result.rows[0].answer).trim().toUpperCase().charAt(0);
        const userAns = String(selectedOption).trim().toUpperCase().charAt(0);

        const isCorrect = dbAns === userAns;
        if (isCorrect) {
            req.session.correct_count++;
            req.session.streak = (req.session.streak || 0) + 1;
        } else {
            req.session.streak = 0;
        }

        const activeTwist = req.session.activeTwist || 'none';
        const qIdx = req.session.current_q_index || 0;
        const riddleIds = req.session.levelRiddleIds || [];
        const isTwoHeaded = activeTwist === 'twoHeaded';

        // Move to next question index (twoHeaded consumes both riddles of the pair)
        req.session.current_q_index += isTwoHeaded ? 2 : 1;

        let levelUp = false;
        let levelFinished = false;
        let levelFailed = false;
        let message = isCorrect ? "Correct!" : "Wrong!";
        let twistEffect = null;
        let pointsAwarded = isCorrect ? 10 : 0;
        let xpAwarded = isCorrect ? 5 : 0;

        let totalPoints = pointsAwarded;
        let totalXP = xpAwarded;

        // Streak bonus
        if (isCorrect && req.session.streak >= 3) {
            const streakBonus = Math.floor(req.session.streak / 3) * 5;
            totalPoints += streakBonus;
            totalXP += streakBonus;
            message = `Correct! 🔥 Streak x${req.session.streak} (+${streakBonus} bonus)`;
        }

        // Golden Question: ×3 points on correct
        if (activeTwist === 'goldenQuestion' && req.session.goldenIndex === qIdx && isCorrect) {
            totalPoints *= 3;
            totalXP *= 3;
            twistEffect = { type: 'goldenQuestion', message: "✨ ×3 GOLDEN QUESTION!" };
        }

        // Lightning Round: double points on correct
        if (activeTwist === 'lightningRound' && isCorrect) {
            totalPoints *= 2;
            totalXP *= 2;
            if (!twistEffect) twistEffect = { type: 'lightningRound', message: "⚡ Double points!" };
        }

        // Bonus Round twist: double points on correct
        if (activeTwist === 'bonusRound' && isCorrect) {
            totalPoints *= 2;
            totalXP *= 2;
            twistEffect = { type: 'bonusRound', message: "🎰 BONUS ROUND — Points doubled!" };
        }

        // Jackpot: every 3 correct in a row pays +50
        if (activeTwist === 'jackpot' && isCorrect && req.session.streak > 0 && req.session.streak % 3 === 0) {
            totalPoints += 50;
            totalXP += 50;
            twistEffect = { type: 'jackpot', message: "🎉 JACKPOT! +50 bonus points!" };
        }

        // Mystery Box: correct answer opens a random reward
        if (activeTwist === 'mysteryBox' && isCorrect) {
            const roll = Math.random();
            let reward = 0;
            if (roll < 0.35) reward = 0;
            else if (roll < 0.7) reward = 20;
            else if (roll < 0.92) reward = 40;
            else reward = 100;
            totalPoints += reward;
            totalXP += reward;
            twistEffect = {
                type: 'mysteryBox',
                reward,
                message: reward > 0 ? `🎁 Mystery Box: +${reward} points!` : "🎁 Mystery Box: ...nothing! 😅"
            };
        }

        // Time Bank: correct answer adds +3 seconds to next question
        if (activeTwist === 'timeBank' && isCorrect) {
            req.session.timeBonus = (req.session.timeBonus || 0) + 3;
            if (!twistEffect) twistEffect = { type: 'timeBank', message: "⏳ +3 seconds banked for next question!" };
        }

        // Remove Points twist: wrong answer removes points (kept mild: -5)
        if (activeTwist === 'removePoints' && !isCorrect) {
            totalPoints = -5;
            totalXP = 0;
            twistEffect = { type: 'removePoints', message: "💸 Lost 5 points!" };
        }

        // Time Thief: wrong answer steals 3 seconds from next question (capped at -6)
        if (activeTwist === 'timeThief' && !isCorrect) {
            req.session.timePenalty = Math.min((req.session.timePenalty || 0) + 3, 6);
            if (!twistEffect) twistEffect = { 
                type: 'timeThief', penalty: 3, totalPenalty: req.session.timePenalty,
                message: "⏱️ Time stolen: -3s on next question!" 
            };
        }

        // Double or Nothing: after level 5, wrong answer costs 2 correct answers (not all)
        const currentPlayingLevel = req.session.playing_level || req.user.current_level || 1;
        if (activeTwist === 'double' && !isCorrect && currentPlayingLevel >= 5) {
            req.session.correct_count = Math.max(0, req.session.correct_count - 2);
            if (!twistEffect) twistEffect = { type: 'double', message: "💀 Double or Nothing — lost 2 correct answers!" };
        }

        // Boss Battle: track strikes; 5 strikes = level attempt fails (retry same level, no level drop)
        if (activeTwist === 'boss') {
            if (!isCorrect) {
                req.session.twistStrikes = (req.session.twistStrikes || 0) + 1;
                twistEffect = { 
                    type: 'boss', strikes: req.session.twistStrikes,
                    message: `👹 Boss Strike ${req.session.twistStrikes}/5!` 
                };
                if (req.session.twistStrikes >= 5) {
                    // Mild: just reset the attempt, keep the player's level
                    req.session.current_q_index = 0;
                    req.session.correct_count = 0;
                    req.session.activeTwist = null;
                    req.session.twistStrikes = 0;
                    req.session.timePenalty = 0;
                    req.session.timeBonus = 0;
                    req.session.goldenIndex = null;
                    req.session.hintUsedIdx = null;
                    req.session.streak = 0;
                    req.session.playing_level = null;
                    req.session.levelRiddleIds = null;
                    req.session.pendingPoints = 0;
                    req.session.pendingXP = 0;
                    return res.json({ 
                        success: isCorrect, correctLetter: dbAns, levelUp: false, levelFinished: true,
                        message: "💀 BOSS DEFEATED YOU! Retry the level.", twistEffect,
                        pointsAwarded: totalPoints, xpAwarded: totalXP, bossDefeat: true 
                    });
                }
            } else {
                twistEffect = { type: 'boss', strikes: req.session.twistStrikes || 0, message: "✅ Boss hit!" };
            }
        }

        // Last Chance / Sudden Death: 2 wrong answers end the level (mild)
        if ((activeTwist === 'lastChance' || activeTwist === 'suddenDeath') && !isCorrect) {
            req.session.twistStrikes = (req.session.twistStrikes || 0) + 1;
            if (req.session.twistStrikes >= 2) {
                // Level failed — discard held points/XP (no award unless level completed)
                req.session.current_q_index = 0;
                req.session.correct_count = 0;
                req.session.activeTwist = null;
                req.session.twistStrikes = 0;
                req.session.timePenalty = 0;
                req.session.timeBonus = 0;
                req.session.goldenIndex = null;
                req.session.hintUsedIdx = null;
                req.session.streak = 0;
                req.session.playing_level = null;
                req.session.levelRiddleIds = null;
                req.session.pendingPoints = 0;
                req.session.pendingXP = 0;
                return res.json({ 
                    success: false, correctLetter: dbAns, levelUp: false, levelFinished: true, levelFailed: true,
                    message: "💀 Second wrong answer — the level is over!", twistEffect,
                    pointsAwarded: totalPoints, xpAwarded: totalXP, streak: 0 
                });
            } else {
                twistEffect = {
                    type: activeTwist,
                    strikes: req.session.twistStrikes,
                    message: "⚠️ Strike 1/2 — one more wrong answer ends the level!"
                };
            }
        }

        // Amnesia: frontend fades out the question after answering
        if (activeTwist === 'amnesia' && !twistEffect) {
            twistEffect = { type: 'amnesia', message: "🧠 Amnesia — Previous answer fades!" };
        }

        // Hold points/XP in session — only awarded when the level is completed (passed)
        req.session.pendingPoints = (req.session.pendingPoints || 0) + totalPoints;
        req.session.pendingXP = (req.session.pendingXP || 0) + totalXP;

        // Check if level finished
        const totalNeeded = riddleIds.length || 10;
        if (req.session.current_q_index >= totalNeeded) {
            levelFinished = true;
            const questionsInLevel = isTwoHeaded ? Math.ceil(totalNeeded / 2) : totalNeeded;
            const required = Math.ceil(questionsInLevel * 0.8);
            const pendingPts = req.session.pendingPoints || 0;
            const pendingXp = req.session.pendingXP || 0;

            if (req.session.correct_count >= required) {
                // Level completed — award all held points & XP now
                await pool.query(
                    'UPDATE users SET points = GREATEST(COALESCE(points,0) + $1, 0), exp = COALESCE(exp,0) + $2 WHERE id = $3',
                    [pendingPts, pendingXp, req.user.id]
                );
                const playingLevel = req.session.playing_level || req.user.current_level;
                // Only level up if completing the highest unlocked level
                if (playingLevel === req.user.current_level) {
                    await pool.query('UPDATE users SET current_level = current_level + 1 WHERE id = $1', [req.user.id]);
                    levelUp = true;
                    message = "LEVEL PASSED! 🏆";
                } else {
                    message = "Level Passed! (Replay — no level up)";
                }
                // Sudden Death perfect run bonus
                if (activeTwist === 'suddenDeath' && req.session.correct_count === questionsInLevel) {
                    await pool.query('UPDATE users SET points = COALESCE(points,0) + 100, exp = COALESCE(exp,0) + 100 WHERE id = $1', [req.user.id]);
                    message = "🏆 PERFECT RUN! +100 bonus!";
                }
            } else {
                // Level failed — held points & XP are discarded
                message = `Level Failed. You need ${required}/${questionsInLevel} to advance.`;
            }
            // Clear for next attempt
            req.session.current_q_index = 0;
            req.session.correct_count = 0;
            req.session.activeTwist = null;
            req.session.twistStrikes = 0;
            req.session.timePenalty = 0;
            req.session.timeBonus = 0;
            req.session.goldenIndex = null;
            req.session.hintUsedIdx = null;
            req.session.streak = 0;
            req.session.playing_level = null;
            req.session.levelRiddleIds = null;
            req.session.pendingPoints = 0;
            req.session.pendingXP = 0;
        }
        res.json({ 
            success: isCorrect, correctLetter: dbAns, levelUp: levelUp, levelFinished,
            message: message, twistEffect, pointsAwarded: totalPoints, xpAwarded: totalXP,
            streak: req.session.streak
        });

    } catch (err) {
        res.status(500).json({ success: false });
    }
});

// --- HINT SYSTEM ---
app.post('/hint', isLoggedIn, async (req, res) => {
    const { riddleId } = req.body;
    const qIdx = req.session.current_q_index || 0;

    if (req.session.hintUsedIdx === qIdx) {
        return res.json({ success: false, error: "Hint already used for this question" });
    }

    try {
        const result = await pool.query('SELECT answer, option_a, option_b, option_c, option_d FROM riddles WHERE id = $1', [riddleId]);
        if (!result.rows[0]) return res.json({ success: false, error: "Riddle not found" });

        const r = result.rows[0];
        const correct = String(r.answer).trim().toUpperCase().charAt(0);
        const wrongOptions = ['A', 'B', 'C', 'D'].filter(o => o !== correct);
        const eliminate = wrongOptions[Math.floor(Math.random() * wrongOptions.length)];

        // Cost: 5 points
        await pool.query('UPDATE users SET points = GREATEST(COALESCE(points, 0) - 5, 0) WHERE id = $1', [req.user.id]);
        req.session.hintUsedIdx = qIdx;

        res.json({ 
            success: true, 
            eliminated: eliminate, 
            eliminatedText: r['option_' + eliminate.toLowerCase()],
            cost: 5 
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// --- XP -> COINS CONVERSION (10 XP = 1 coin) ---
app.post('/convert-xp', isLoggedIn, async (req, res) => {
    const amt = parseInt(req.body.amount);

    if (!amt || amt < 10 || amt % 10 !== 0) {
        return res.json({ success: false, error: "Amount must be a multiple of 10 XP" });
    }

    try {
        const r = await pool.query('SELECT exp, coins FROM users WHERE id = $1', [req.user.id]);
        const exp = r.rows[0].exp || 0;
        if (exp < amt) {
            return res.json({ success: false, error: "Not enough XP" });
        }
        const coins = Math.floor(amt / 10);
        const updated = await pool.query(
            'UPDATE users SET exp = exp - $1, coins = COALESCE(coins, 0) + $2 WHERE id = $3 RETURNING exp, coins',
            [amt, coins, req.user.id]
        );
        res.json({ 
            success: true, 
            coinsGained: coins, 
            expLeft: updated.rows[0].exp, 
            coins: updated.rows[0].coins 
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// --- 2. THE SCOREBOARD ROUTE ---
app.get('/api/scoreboard', async (req, res) => {
    try {
        const result = await pool.query('SELECT username, points, current_level AS level FROM users ORDER BY points DESC LIMIT 5');
        res.json(result.rows);
    } catch (err) {
        res.status(500).json([]);
    }
});

// Gauntlet Mode - Speed Drill
app.get('/gauntlet', async (req, res) => {
    if (!req.isAuthenticated()) return res.redirect('/signin');
    
    try {
        // Change 'db' to 'pool' here
        const riddles = await pool.query('SELECT * FROM riddles ORDER BY RANDOM() LIMIT 20');

        res.render('gauntlet', {
            user: req.user,
            riddles: riddles.rows,
            title: "Gauntlet Mode"
        });
    } catch (err) {
        console.error("Gauntlet Route Error:", err);
        res.redirect('/dashboard');
    }
});

// Post route to handle gauntlet completion
app.post('/gauntlet/complete', async (req, res) => {
    if (!req.isAuthenticated()) return res.status(401).json({ success: false });

    const { score } = req.body;
    const userId = req.user.id;
    const xpGained = score * 5; 

    try {
        // Changed "xp" to "exp" to match your table schema
        await pool.query(
            'UPDATE users SET exp = COALESCE(exp, 0) + $1, points = points + $1 WHERE id = $2', 
            [xpGained, userId]
        );
        res.json({ success: true, xpGained });
    } catch (err) {
        console.error("Gauntlet Update Error:", err);
        res.status(500).json({ success: false });
    }
});

// --- AI (GEMINI) QUESTION GENERATION ---

// In-memory fallback for serverless hosts where session memory may reset between requests
let globalGeminiApiKey = process.env.GEMINI_API_KEY || null;

// Admin sets Gemini API key from dashboard
app.post('/admin/set-api-key', isAdmin, (req, res) => {
    const { apiKey } = req.body;
    if (!apiKey || apiKey.trim().length < 10) {
        return res.status(400).json({ success: false, error: "Invalid API key" });
    }
    req.session.geminiApiKey = apiKey.trim();
    globalGeminiApiKey = apiKey.trim();
    res.json({ success: true, message: "Gemini API key saved for this session" });
});

// Admin generates riddles using Gemini AI — one click, no options needed
app.post('/admin/ai-generate', isAdmin, async (req, res) => {
    const apiKey = req.session.geminiApiKey || process.env.GEMINI_API_KEY;

    if (!apiKey) {
        return res.status(400).json({ 
            success: false, 
            error: "No Gemini API key configured. Add one in the admin dashboard." 
        });
    }

    // Auto-pick topic and difficulty so the admin only chooses the count (5-50)
    const topics = [
        "general knowledge", "animals", "space", "nature", "food", "music",
        "sports", "science", "history", "movies", "travel", "technology",
        "words and language", "logic", "everyday objects", "the human body"
    ];
    const difficulties = ["easy", "medium", "hard"];
    const body = req.body || {};
    const topicStr = body.topic || topics[Math.floor(Math.random() * topics.length)];
    const diff = body.difficulty || difficulties[Math.floor(Math.random() * difficulties.length)];
    const num = Math.min(Math.max(parseInt(body.count) || 10, 5), 50);

    const prompt = `Generate exactly ${num} multiple-choice riddles about "${topicStr}" with difficulty "${diff}".
Make them fun, clear and varied, with 4 options each and short answers.
For each riddle, provide: question, option_a, option_b, option_c, option_d, and answer (just the letter A/B/C/D).
The answer must be exactly one letter: A, B, C, or D.
Return ONLY a valid JSON array with no markdown, no explanation, no code blocks.
Example format: [{"question": "...", "option_a": "...", "option_b": "...", "option_c": "...", "option_d": "...", "answer": "A"}]`;

    // Preferred Gemini models (newest first) — try directly for lower latency
    const preferredModels = [
        'gemini-2.5-flash',
        'gemini-2.0-flash',
        'gemini-flash-latest',
        'gemini-2.5-flash-lite',
        'gemini-2.5-pro',
        'gemini-1.5-flash-latest',
        'gemini-1.5-pro-latest'
    ];

    async function callGemini(model) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 55000);
        try {
            const reqBody = {
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: {
                    temperature: 0.8,
                    maxOutputTokens: Math.min(30000, Math.max(4096, num * 160))
                }
            };
            // Disable "thinking" on 2.5 flash models for much faster output
            if (model.includes('2.5-flash')) {
                reqBody.generationConfig.thinkingConfig = { thinkingBudget: 0 };
            }
            return await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(reqBody),
                    signal: controller.signal
                }
            );
        } finally {
            clearTimeout(timer);
        }
    }

    try {
        let geminiRes = null;
        let lastErr = '';
        for (const model of preferredModels) {
            try {
                geminiRes = await callGemini(model);
            } catch (e) {
                lastErr = `Request failed (${model}): ${e.message}`;
                continue;
            }
            if (geminiRes.ok) break;
            lastErr = `Gemini API error (${model}): ${geminiRes.status} ${await geminiRes.text()}`;
            // Stop on auth/quota errors; try the next model when this one is unavailable
            if (geminiRes.status === 401 || geminiRes.status === 403 || geminiRes.status === 429) break;
        }

        if (!geminiRes || !geminiRes.ok) {
            return res.status(500).json({ success: false, error: lastErr || "Gemini API request failed" });
        }

        const geminiData = await geminiRes.json();
        const rawText = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || "";

        // --- Robust JSON extraction ---
        // 1. Strip ALL markdown code fences (```json, ```, etc.)
        let jsonText = rawText
            .replace(/```json\s*/gi, '')
            .replace(/```\s*/gi, '')
            .replace(/```/gi, '')
            .trim();

        // 2. If it starts with text like "Here is..." cut everything before the first '['
        const firstBracket = jsonText.indexOf('[');
        if (firstBracket > 0) jsonText = jsonText.slice(firstBracket);

        // 3. Try to parse the full array
        let generatedRiddles;
        try {
            generatedRiddles = JSON.parse(jsonText);
        } catch (parseErr) {
            // 4. Array might be truncated — salvage complete objects one-by-one
            const innerStart = jsonText.indexOf('[');
            if (innerStart === -1) {
                return res.status(500).json({ 
                    success: false, 
                    error: "AI did not return a JSON array of riddles" 
                });
            }
            const innerText = jsonText.slice(innerStart + 1); // everything after '['
            generatedRiddles = [];
            let objStart = innerText.indexOf('{');
            while (objStart !== -1) {
                // find matching closing brace for this object (naive: last '}' before next '{')
                let objEnd = innerText.indexOf('}', objStart);
                if (objEnd === -1) break; // incomplete last object — stop
                const objText = innerText.slice(objStart, objEnd + 1);
                try {
                    const obj = JSON.parse(objText);
                    if (obj.question && obj.option_a && obj.option_b && obj.option_c && obj.option_d) {
                        generatedRiddles.push(obj);
                    }
                } catch (e) {
                    // skip malformed object
                }
                objStart = innerText.indexOf('{', objEnd + 1);
            }
            if (generatedRiddles.length === 0) {
                return res.status(500).json({ 
                    success: false, 
                    error: "Failed to parse AI response as JSON" 
                });
            }
        }

        // Normalize: ensure answer is a single letter A-D
        const normalized = generatedRiddles.map(r => ({
            question: r.question || "",
            option_a: r.option_a || "",
            option_b: r.option_b || "",
            option_c: r.option_c || "",
            option_d: r.option_d || "",
            answer: String(r.answer || "").trim().toUpperCase().charAt(0)
        })).filter(r => r.question && r.option_a && r.option_b && r.option_c && r.option_d && /^[ABCD]$/.test(r.answer));

        res.json({ 
            success: true, 
            count: normalized.length,
            riddles: normalized 
        });
    } catch (err) {
        console.error("AI Generation Error:", err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// --- GOOGLE ANALYTICS ---

// Admin sets Google Analytics tracking ID
app.post('/admin/set-analytics', isAdmin, (req, res) => {
    const { trackingId } = req.body;
    if (!trackingId || !/^G-[A-Z0-9]+$/i.test(trackingId.trim())) {
        return res.status(400).json({ success: false, error: "Invalid Google Analytics ID (should look like G-XXXXXXXXXX)" });
    }
    req.session.gaTrackingId = trackingId.trim();
    globalGaTrackingId = trackingId.trim();
    res.json({ success: true, message: "Google Analytics tracking ID saved" });
});

// Admin analytics stats endpoint (server-side metrics)
app.get('/admin/analytics-data', isAdmin, async (req, res) => {
    try {
        const totalUsers = await pool.query('SELECT COUNT(*) FROM users');
        const totalRiddles = await pool.query('SELECT COUNT(*) FROM riddles');
        const avgLevel = await pool.query('SELECT COALESCE(AVG(current_level), 0) AS avg FROM users');
        const topRiddles = await pool.query('SELECT username, current_level, points, exp FROM users ORDER BY points DESC LIMIT 10');
        const recentUsers = await pool.query('SELECT username, created_at FROM users ORDER BY created_at DESC LIMIT 10');
        const activePlayers = await pool.query('SELECT COUNT(*) FROM users WHERE points > 0');
        const totals = await pool.query('SELECT COALESCE(SUM(points),0) AS points, COALESCE(SUM(exp),0) AS exp, COALESCE(SUM(coins),0) AS coins FROM users');
        const levels = await pool.query('SELECT current_level, COUNT(*) AS players FROM users GROUP BY current_level ORDER BY current_level ASC');
        const gaTrackingId = req.session.gaTrackingId || globalGaTrackingId || process.env.GA_TRACKING_ID || null;

        const questionCount = parseInt(totalRiddles.rows[0].count);

        res.json({
            success: true,
            stats: {
                totalUsers: parseInt(totalUsers.rows[0].count),
                totalRiddles: questionCount,
                totalQuestions: questionCount,
                totalLevels: Math.max(1, Math.ceil(questionCount / 10)),
                avgLevel: parseFloat(avgLevel.rows[0].avg).toFixed(1),
                activePlayers: parseInt(activePlayers.rows[0].count),
                totalPoints: parseInt(totals.rows[0].points),
                totalXP: parseInt(totals.rows[0].exp),
                totalCoins: parseInt(totals.rows[0].coins),
                topPlayers: topRiddles.rows,
                recentUsers: recentUsers.rows,
                levelDistribution: levels.rows,
                gaTrackingId
            }
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// 5. START SERVER
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`
    ✅ ALITE RIDDLES SERVER ACTIVE
    🔗 Local URL: http://localhost:${PORT}
    📂 Current File: app.js
    `);
});
