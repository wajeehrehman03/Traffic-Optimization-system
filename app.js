// Wait for DOM to load
document.addEventListener('DOMContentLoaded', () => {
    // Initialize Lucide Icons
    lucide.createIcons();

    // Navigation Logic
    const navLinks = document.querySelectorAll('.nav-links a');
    const panels = document.querySelectorAll('.panel');
    const topNav = document.getElementById('top-nav');
    const loginForm = document.getElementById('login-form');

    // Handle Login
    if (loginForm) {
        loginForm.addEventListener('submit', (e) => {
            e.preventDefault();
            // Simulate successful login, navigate to home
            switchPanel('panel-home');
        });
    }

    // Handle Navigation Clicks
    navLinks.forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            const targetId = link.getAttribute('data-target');
            
            // Update active state on nav links
            navLinks.forEach(nav => nav.classList.remove('active'));
            link.classList.add('active');

            // Switch panel
            switchPanel(targetId);
        });
    });

    function switchPanel(panelId) {
        // Hide all panels
        panels.forEach(panel => {
            panel.classList.remove('active');
            panel.classList.add('hidden');
        });

        // Show target panel
        const targetPanel = document.getElementById(panelId);
        if (targetPanel) {
            targetPanel.classList.remove('hidden');
            targetPanel.classList.add('active');
        }

        // Show/Hide top nav based on panel
        if (panelId === 'panel-login') {
            topNav.classList.add('hidden');
        } else {
            topNav.classList.remove('hidden');
        }

        // Handle Map rendering if switching to home panel
        if (panelId === 'panel-home' && map) {
            setTimeout(() => {
                map.invalidateSize();
            }, 300); // Increased timeout to ensure transitions finish
        }
    }

    // Initialize Map
    let map = null;
    const mapContainer = document.getElementById('world-map');
    if (mapContainer) {
        // Initialize the map, centering on a generic location (e.g., Lahore since it was in the mockup)
        map = L.map('world-map', {
            zoomControl: false // Disable default zoom to keep our custom look, though we removed our custom buttons in HTML, we can let user use scroll
        }).setView([31.5204, 74.3587], 13);
        
        // Add default zoom control at bottom right to not conflict with search
        L.control.zoom({
            position: 'bottomleft'
        }).addTo(map);

        // Dark theme tile layer - updated URL for reliability
        L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
            subdomains: 'abcd',
            maxZoom: 20
        }).addTo(map);

        // Add a dummy marker for an intersection
        L.circleMarker([31.5204, 74.3587], {
            color: '#ef4444',
            fillColor: '#ef4444',
            fillOpacity: 1,
            radius: 5
        }).addTo(map).bindPopup('Main St & 5th Ave');

        // Robust handling of map container resizing
        if (window.ResizeObserver) {
            const resizeObserver = new ResizeObserver(() => {
                map.invalidateSize();
            });
            resizeObserver.observe(mapContainer);
        }
    }

    // Signal Override Logic
    const btnOverride = document.getElementById('btn-override');
    const overrideModal = document.getElementById('override-modal');
    const btnCancelOverride = document.getElementById('btn-cancel-override');
    const btnConfirmOverride = document.getElementById('btn-confirm-override');
    const sliders = document.querySelectorAll('.slider');

    if (btnOverride && overrideModal) {
        btnOverride.addEventListener('click', () => {
            overrideModal.classList.remove('hidden');
        });
        
        btnCancelOverride.addEventListener('click', () => {
            overrideModal.classList.add('hidden');
        });

        btnConfirmOverride.addEventListener('click', () => {
            overrideModal.classList.add('hidden');
            // Simulate override action
            alert('Signal phase overridden successfully!');
        });
    }

    sliders.forEach(slider => {
        slider.addEventListener('input', (e) => {
            const valDisplay = e.target.nextElementSibling;
            if (valDisplay && valDisplay.classList.contains('range-val')) {
                valDisplay.textContent = e.target.value;
            }
        });
    });

    // Analytics Chart
    const ctx = document.getElementById('vehicleChart');
    if (ctx) {
        new Chart(ctx, {
            type: 'line',
            data: {
                labels: ['00:00', '02:00', '04:00', '06:00', '08:00', '10:00', '12:00', '14:00', '15:00', '17:30', '19:00', '21:00', '23:59'],
                datasets: [
                    {
                        label: 'Main St Southbound',
                        data: [200, 100, 50, 400, 1000, 500, 400, 700, 500, 1500, 400, 700, 200],
                        borderColor: '#10b981',
                        backgroundColor: 'rgba(16, 185, 129, 0.1)',
                        tension: 0.4,
                        fill: true
                    },
                    {
                        label: '5th Ave Eastbound',
                        data: [100, 50, 30, 200, 1400, 600, 300, 1000, 600, 1200, 300, 400, 100],
                        borderColor: '#3b82f6',
                        backgroundColor: 'transparent',
                        tension: 0.4,
                        fill: false
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'top',
                        align: 'end',
                        labels: {
                            color: '#94a3b8',
                            usePointStyle: true,
                            boxWidth: 8
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { color: '#334155', drawBorder: false },
                        ticks: { color: '#94a3b8' }
                    },
                    y: {
                        grid: { color: '#334155', drawBorder: false },
                        ticks: { color: '#94a3b8', stepSize: 300 }
                    }
                }
            }
        });
    }

    // Heat Map Grid Generation
    const heatmapGrid = document.querySelector('.grid');
    if (heatmapGrid) {
        const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
        const colors = [
            '#064e3b', '#065f46', '#047857', '#059669', // Greens (Low)
            '#b45309', '#d97706', '#f59e0b', // Yellows/Oranges (Medium)
            '#b91c1c', '#dc2626', '#ef4444'  // Reds (High)
        ];
        
        days.forEach(day => {
            // Create day label
            const dayLabel = document.createElement('div');
            dayLabel.textContent = day;
            dayLabel.style.fontSize = '0.75rem';
            dayLabel.style.color = '#94a3b8';
            dayLabel.style.display = 'flex';
            dayLabel.style.alignItems = 'center';
            dayLabel.style.justifyContent = 'flex-end';
            dayLabel.style.paddingRight = '0.5rem';
            // We need to inject this into the left axis ideally, but for simplicity we can just render the cells
        });

        // Let's just generate the 7x24 cells
        for (let i = 0; i < 7; i++) { // 7 days
            for (let j = 0; j < 24; j++) { // 24 hours
                const cell = document.createElement('div');
                cell.style.aspectRatio = '1';
                cell.style.borderRadius = '2px';
                
                // Simulate peak hours around 8am and 5pm
                let intensity = 0;
                if ((j >= 7 && j <= 9) || (j >= 16 && j <= 18)) {
                    intensity = Math.floor(Math.random() * 5) + 5; // Higher index for reds/oranges
                } else {
                    intensity = Math.floor(Math.random() * 4); // Lower index for greens
                }
                
                // Weekend adjustment
                if (i >= 5) {
                    intensity = Math.floor(Math.random() * 3);
                }
                
                cell.style.backgroundColor = colors[intensity];
                heatmapGrid.appendChild(cell);
            }
        }
    }
});
