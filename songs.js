let songs = JSON.parse(localStorage.getItem('cureations-songs') || '[]');
let currentFilter = 'all';
let currentSearch = '';

function saveSongs() {
    localStorage.setItem('cureations-songs', JSON.stringify(songs));
}

function renderSongs() {
    const container = document.getElementById('songsContainer');
    const emptyState = document.getElementById('emptyState');

    let filtered = songs;
    if (currentFilter !== 'all') {
        filtered = filtered.filter(s => s.status === currentFilter);
    }
    if (currentSearch) {
        filtered = filtered.filter(s =>
            s.name.toLowerCase().includes(currentSearch) ||
            s.artist.toLowerCase().includes(currentSearch) ||
            s.album.toLowerCase().includes(currentSearch)
        );
    }

    // Clear existing cards but keep empty state
    container.querySelectorAll('.song-card').forEach(c => c.remove());

    if (filtered.length === 0) {
        emptyState.style.display = 'block';
        return;
    }

    emptyState.style.display = 'none';

    filtered.forEach(song => {
        const card = document.createElement('div');
        card.className = 'song-card';
        card.dataset.id = song.id;
        card.innerHTML = `
            <div class="song-cover">
                ${song.cover ? `<img src="${song.cover}" alt="cover">` : '🎵'}
            </div>
            <div class="song-info">
                <p class="song-name">${song.name}</p>
                <p class="song-artist">${song.artist}</p>
                <p class="song-album">${song.album}</p>
                <p class="song-duration">${song.duration}</p>
            </div>
            <button class="fav-btn ${song.status === 'favourite' ? 'faved' : ''}" data-id="${song.id}">
                ${song.status === 'favourite' ? '♥' : '♡'}
            </button>
        `;

        card.querySelector('.fav-btn').addEventListener('click', (e) => {
            e.stopPropagation();
            const s = songs.find(s => s.id === song.id);
            if (s) {
                s.status = s.status === 'favourite' ? 'listening' : 'favourite';
                saveSongs();
                renderSongs();
            }
        });

        container.appendChild(card);
    });
}

window.addSongToLibrary = function(song) {
    songs.unshift(song);
    saveSongs();
    renderSongs();
};

window.filterByStatus = function(status) {
    currentFilter = status;
    renderSongs();
};

window.filterBySearch = function(query) {
    currentSearch = query.toLowerCase();
    renderSongs();
};

// Initial render
renderSongs();