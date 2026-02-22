const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();
const multer = require('multer');
const upload = multer({ storage: multer.memoryStorage() }); // Store file in RAM temporarily

const app = express();
app.use(cors({ 
    origin: [
        'http://localhost:5500', 
        'http://127.0.0.1:5500', 
        'http://localhost:7000',   // <--- ADD THIS LINE
        'http://127.0.0.1:7000'    // <--- ADD THIS LINE FOR SAFETY
    ],
    credentials: true 
}));
app.use(express.json());
app.use(cookieParser());

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY);

// ===== MIDDLEWARE =====
function authMiddleware(req, res, next) {
    const token = req.cookies.token;
    if (!token) return res.status(401).json({ error: 'Not logged in' });
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.user = decoded;
        next();
    } catch {
        res.status(401).json({ error: 'Invalid token' });
    }
}

// ===== AUTH ROUTES =====

// Signup
app.post('/api/auth/signup', async (req, res) => {
    try {
        const { username, email, password } = req.body;
        if (!username || !email || !password)
            return res.status(400).json({ error: 'All fields required' });

        // Check if user exists
        const { data: existing } = await supabase
            .from('users')
            .select('id')
            .or(`email.eq.${email},username.eq.${username}`)
            .single();

        if (existing) return res.status(400).json({ error: 'Username or email already taken' });

        // Hash password
        const hashed = await bcrypt.hash(password, 10);

        // Create user
        const { data: user, error } = await supabase
            .from('users')
            .insert({ username, email, password: hashed })
            .select()
            .single();

        if (error) return res.status(500).json({ error: error.message });

        // Set cookie
        const token = jwt.sign({ id: user.id, username: user.username }, process.env.JWT_SECRET, { expiresIn: '7d' });
        res.cookie('token', token, { httpOnly: true, maxAge: 7 * 24 * 60 * 60 * 1000 });
        res.json({ user: { id: user.id, username: user.username, email: user.email } });

    } catch (err) {
        res.status(500).json({ error: 'Signup failed' });
    }
});

// Login
app.post('/api/auth/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password)
            return res.status(400).json({ error: 'All fields required' });

        // Find user
        const { data: user } = await supabase
            .from('users')
            .select('*')
            .eq('email', email)
            .single();

        if (!user) return res.status(400).json({ error: 'Invalid email or password' });

        // Check password
        const valid = await bcrypt.compare(password, user.password);
        if (!valid) return res.status(400).json({ error: 'Invalid email or password' });

        // Set cookie
        const token = jwt.sign({ id: user.id, username: user.username }, process.env.JWT_SECRET, { expiresIn: '7d' });
        res.cookie('token', token, { httpOnly: true, maxAge: 7 * 24 * 60 * 60 * 1000 });
        res.json({ user: { id: user.id, username: user.username, email: user.email } });

    } catch (err) {
        res.status(500).json({ error: 'Login failed' });
    }
});

// Logout
app.post('/api/auth/logout', (req, res) => {
    res.clearCookie('token');
    res.json({ message: 'Logged out' });
});

// Get current user
app.get('/api/auth/me', authMiddleware, async (req, res) => {
    const { data: user, error } = await supabase
        .from('users')
        .select('id, username, email, bio, avatar_url') // <--- Make sure 'bio' is here!
        .eq('id', req.user.id)
        .single();
        
    if (error) return res.status(400).json({ error: error.message });
    res.json({ user });
});
// Update profile details (Name and Bio)
app.put('/api/auth/update', authMiddleware, async (req, res) => {
    try {
        const { username, bio } = req.body;
        
        const { data, error } = await supabase
            .from('users')
            .update({ username, bio })
            .eq('id', req.user.id) // Security: Only update the logged-in user
            .select()
            .single();

        if (error) return res.status(400).json({ error: error.message });
        
        res.json({ message: 'Profile updated successfully', user: data });
    } catch (err) {
        res.status(500).json({ error: 'Update failed' });
    }
});
// Upload Profile Picture
app.post('/api/auth/upload-avatar', authMiddleware, upload.single('avatar'), async (req, res) => {
    try {
        const file = req.file;
        if (!file) return res.status(400).json({ error: 'No file uploaded' });

        const fileExt = file.originalname.split('.').pop();
        const fileName = `${req.user.id}-${Date.now()}.${fileExt}`;
        const filePath = `${fileName}`;

        // 1. Upload to Supabase Storage
        const { data: uploadData, error: uploadError } = await supabase.storage
            .from('avatars')
            .upload(fileName, req.file.buffer, { contentType: req.file.mimetype });

        if (uploadError) {
            console.error("Supabase Storage Error:", uploadError); // This prints the REAL error to your terminal
            return res.status(500).json({ error: uploadError.message });
        }

        // 2. Get the Public URL
        const { data: { publicUrl } } = supabase.storage
            .from('avatars')
            .getPublicUrl(filePath);

        // 3. Update the user's avatar_url in the database
        await supabase
            .from('users')
            .update({ avatar_url: publicUrl })
            .eq('id', req.user.id);

        res.json({ message: 'Avatar updated!', url: publicUrl });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});
// Search users
app.get('/api/users/search', async (req, res) => {
    const { q } = req.query;
    let query = supabase
        .from('users')
        .select('id, username, bio, avatar_url');
    
    if (q) {
        query = query.ilike('username', `%${q}%`);
    }

    const { data: users } = await query.limit(20);
    res.json({ users });
});
// Get user stats
app.get('/api/users/:id/stats', async (req, res) => {
    const { id } = req.params;

    const [songs, movies, books, followers, following] = await Promise.all([
        supabase.from('songs').select('id', { count: 'exact' }).eq('user_id', id),
        supabase.from('movies').select('id', { count: 'exact' }).eq('user_id', id),
        supabase.from('books').select('id', { count: 'exact' }).eq('user_id', id),
        supabase.from('followers').select('id', { count: 'exact' }).eq('following_id', id),
        supabase.from('followers').select('id', { count: 'exact' }).eq('follower_id', id),
    ]);

    res.json({
        songs: songs.count || 0,
        movies: movies.count || 0,
        books: books.count || 0,
        followers: followers.count || 0,
        following: following.count || 0
    });
});
// Get user's songs (public - for profile viewing)
app.get('/api/users/:id/songs', async (req, res) => {
    const { data: songs } = await supabase
        .from('songs')
        .select('*')
        .eq('user_id', req.params.id)
        .order('created_at', { ascending: false });
    res.json({ songs: songs || [] });
});

// Get user's movies (public)
app.get('/api/users/:id/movies', async (req, res) => {
    const { data: movies } = await supabase
        .from('movies')
        .select('*')
        .eq('user_id', req.params.id)
        .order('created_at', { ascending: false });
    res.json({ movies: movies || [] });
});

// Get user's books (public)
app.get('/api/users/:id/books', async (req, res) => {
    const { data: books } = await supabase
        .from('books')
        .select('*')
        .eq('user_id', req.params.id)
        .order('created_at', { ascending: false });
    res.json({ books: books || [] });
});
// Get single user by ID
app.get('/api/users/:id', async (req, res) => {
    const { data: user } = await supabase
        .from('users')
        .select('id, username, bio, avatar_url')
        .eq('id', req.params.id)
        .single();
    res.json({ user });
});
// ===== SONGS ROUTES =====

// Get user's songs
app.get('/api/songs', authMiddleware, async (req, res) => {
    const { data: songs } = await supabase
        .from('songs')
        .select('*')
        .eq('user_id', req.user.id)
        .order('created_at', { ascending: false });
    res.json({ songs });
});

// Add song
app.post('/api/songs', authMiddleware, async (req, res) => {
    const { spotify_id, name, artist, album, duration, cover, status } = req.body;
    const { data: song, error } = await supabase
        .from('songs')
        .insert({ user_id: req.user.id, spotify_id, name, artist, album, duration, cover, status })
        .select()
        .single();
    if (error) return res.status(500).json({ error: error.message });
    res.json({ song });
});

// Delete song
app.delete('/api/songs/:id', authMiddleware, async (req, res) => {
    await supabase.from('songs').delete().eq('id', req.params.id).eq('user_id', req.user.id);
    res.json({ message: 'Deleted' });
});

// Update song status
app.patch('/api/songs/:id', authMiddleware, async (req, res) => {
    const { status } = req.body;
    const { data: song } = await supabase
        .from('songs')
        .update({ status })
        .eq('id', req.params.id)
        .eq('user_id', req.user.id)
        .select()
        .single();
    res.json({ song });
});


// ===== SPOTIFY SEARCH =====
let accessToken = null;
let tokenExpiry = null;

async function getAccessToken() {
    if (accessToken && tokenExpiry && Date.now() < tokenExpiry) return accessToken;
    const response = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Authorization': 'Basic ' + Buffer.from(
                process.env.SPOTIFY_CLIENT_ID + ':' + process.env.SPOTIFY_CLIENT_SECRET
            ).toString('base64')
        },
        body: 'grant_type=client_credentials'
    });
    const data = await response.json();
    accessToken = data.access_token;
    tokenExpiry = Date.now() + (data.expires_in * 1000);
    return accessToken;
}

app.get('/api/search/songs', async (req, res) => {
    try {
        const { q } = req.query;
        if (!q) return res.json({ tracks: [] });
        const token = await getAccessToken();
        const response = await fetch(
            `https://api.spotify.com/v1/search?q=$${encodeURIComponent(q)}&type=track&limit=10`,
            { headers: { 'Authorization': `Bearer ${token}` } }
        );
        const data = await response.json();
        const tracks = data.tracks.items.map(track => ({
            id: track.id,
            name: track.name,
            artist: track.artists[0].name,
            album: track.album.name,
            duration: Math.floor(track.duration_ms / 60000) + ':' +
                String(Math.floor((track.duration_ms % 60000) / 1000)).padStart(2, '0'),
            cover: track.album.images[1]?.url || track.album.images[0]?.url,
            spotify_url: track.external_urls.spotify
        }));
        res.json({ tracks });
    } catch (err) {
        res.status(500).json({ error: 'Search failed' });
    }
});

const PORT = process.env.PORT || 3000;

try {
    app.listen(PORT, () => {
        console.log(`✅ Success! Cureations running on http://localhost:${PORT}`);
    }).on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            console.error(`❌ Error: Port ${PORT} is already in use!`);
        } else {
            console.error(`❌ Server error:`, err);
        }
    });
} catch (e) {
    console.error("❌ The server failed to start entirely:", e);
}