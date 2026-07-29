/* ==========================================================
   Soumyajit PWA - Complete Automated Backend Server
   ========================================================== */
const admin = require('firebase-admin');
const cron = require('node-cron');
const express = require('express');

const app = express();

// 1. Firebase Admin Initialize
const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
});

const db = admin.firestore();
const messaging = admin.messaging();

// Simple Express route for Render Ping
app.get('/', (req, res) => {
    res.send("Soumyajit's PWA Notification Server is UP and Running! 🚀");
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`🌍 Web server is listening on port ${PORT}`);
    console.log("🚀 Soumyajit's Backend Server is UP and Running!");
    console.log("⏳ Automated Cron Jobs active for IST Timezone...");
});

// ==========================================================
// CENTRAL HELPER: India Standard Time (IST) Details
// ==========================================================
function getISTTime(offsetDays = 0) {
    const now = new Date();
    if (offsetDays !== 0) {
        now.setDate(now.getDate() + offsetDays);
    }
    
    // YYYY-MM-DD
    const dateStr = now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).split('/').join('-');
    
    // Day Name (Monday, Tuesday, etc.)
    const dayName = now.toLocaleDateString("en-US", { timeZone: "Asia/Kolkata", weekday: "long" });
    
    // Current minutes from midnight (0 to 1439)
    const options = { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: 'numeric', hour12: false };
    const parts = new Intl.DateTimeFormat('en-US', options).formatToParts(now);
    const hours = Number(parts.find(p => p.type === 'hour').value);
    const minutes = Number(parts.find(p => p.type === 'minute').value);
    const totalMinutes = (hours * 60) + minutes;
    
    // HH:MM string
    const timeStr = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;

    return { dateStr, dayName, totalMinutes, timeStr };
}

// Helper: Push notification sender
async function sendPush(fcmToken, title, body, url = '/') {
    if (!fcmToken) return;
    const payload = {
        notification: { title, body },
        data: { url },
        token: fcmToken
    };
    try {
        await messaging.send(payload);
        console.log(`✅ Push Sent: "${title}"`);
    } catch (e) {
        console.error("❌ Push Failed:", e.message);
    }
}

// ==========================================================
// 1. HOLIDAY / FREE-DAY CHILL ALERT (Har Raat 9:00 PM IST)
// ==========================================================
// Check kal koi class hai ya holiday hai
cron.schedule('0 21 * * *', async () => {
    console.log('🏖️ [9 PM IST] Checking tomorrow for Holidays or Free Days...');
    const tomorrow = getISTTime(1); // Kal ka IST time details

    try {
        const usersSnap = await db.collection('users').where('fcmToken', '!=', null).get();
        for (const userDoc of usersSnap.docs) {
            const uid = userDoc.id;
            const fcmToken = userDoc.data().fcmToken;

            // Check 1: Kya kal Sunday hai?
            if (tomorrow.dayName === 'Sunday') {
                await sendPush(
                    fcmToken,
                    "🏖️ Sunday Chill!",
                    "Tomorrow is Sunday. Sleep well and enjoy your day off!",
                    "/"
                );
                continue;
            }

            // Check 2: Kya kal Calendar Holiday mark ki hai?
            const holSnap = await db.collection('users').doc(uid).collection('holidays').where('date', '==', tomorrow.dateStr).get();
            if (!holSnap.empty) {
                const reason = holSnap.docs[0].data().reason || 'Holiday';
                await sendPush(
                    fcmToken,
                    "🏖️ No College Tomorrow!",
                    `Tomorrow is a holiday (${reason}). No need to wake up early!`,
                    "/"
                );
                continue;
            }

            // Check 3: Kya kal koi Class scheduled hi nahi hai (e.g. Guruvar / Saturday)?
            const subSnap = await db.collection('users').doc(uid).collection('subjects').get();
            let hasClassTomorrow = false;

            subSnap.forEach((subDoc) => {
                const sub = subDoc.data();
                if (sub.slots && sub.slots.some(slot => slot.day === tomorrow.dayName)) {
                    hasClassTomorrow = true;
                }
            });

            if (!hasClassTomorrow) {
                await sendPush(
                    fcmToken,
                    `🏖️ Free Day Tomorrow (${tomorrow.dayName})!`,
                    "No classes scheduled in your timetable for tomorrow. Relax!",
                    "/"
                );
            }
        }
    } catch (err) {
        console.error("Holiday Cron Error:", err);
    }
});

// ==========================================================
// 2. CLASS COUNTDOWN (15m, 10m, 5m) - Har Minute Chalega
// ==========================================================
cron.schedule('* * * * *', async () => {
    const { dateStr, dayName, totalMinutes, timeStr } = getISTTime();
    console.log(`[${timeStr} IST] Checking schedules for ${dayName}...`);

    try {
        const usersSnap = await db.collection('users').where('fcmToken', '!=', null).get();
        for (const userDoc of usersSnap.docs) {
            const uid = userDoc.id;
            const fcmToken = userDoc.data().fcmToken;

            // Aaj Holiday hai toh koi reminder nahi
            const holSnap = await db.collection('users').doc(uid).collection('holidays').where('date', '==', dateStr).get();
            if (!holSnap.empty) continue;

            const subSnap = await db.collection('users').doc(uid).collection('subjects').get();
            subSnap.forEach((subDoc) => {
                const sub = subDoc.data();
                if (!sub.slots) return;

                sub.slots.forEach(async (slot) => {
                    if (slot.day !== dayName) return;

                    const [h, m] = slot.startTime.split(':').map(Number);
                    const classStartMins = (h * 60) + m;
                    const diff = classStartMins - totalMinutes; // Kitne minute bache hain
                    const room = slot.classroom || sub.classroom || 'Main Hall';

                    if (diff === 15) {
                        await sendPush(
                            fcmToken,
                            "⏳ 15 Mins to Class!",
                            `${sub.name} starts in 15 mins at [Room: ${room}]. Get ready!`,
                            "/"
                        );
                    } else if (diff === 10) {
                        await sendPush(
                            fcmToken,
                            "⚠️ 10 Mins Remaining!",
                            `Head towards [Room: ${room}] for ${sub.name}. Don't be late!`,
                            "/"
                        );
                    } else if (diff === 5) {
                        await sendPush(
                            fcmToken,
                            "🚨 FINAL CALL: 5 Mins Left!",
                            `${sub.name} is starting in 5 mins! Hurry up to [Room: ${room}]!`,
                            "/"
                        );
                    }
                });
            });
        }
    } catch (err) {
        console.error("Countdown Cron Error:", err);
    }
});

// ==========================================================
// 3. NIGHT NAGGING (8 PM se 11:30 PM, Har 30 min me)
// ==========================================================
// Cron pattern: Har 0 aur 30 minute pe, raat 20 se 23 baje ke beech
cron.schedule('0,30 20-23 * * *', async () => {
    const { dateStr, dayName } = getISTTime();
    console.log(`📋 [Night Nagging] Checking attendance for ${dateStr}...`);

    try {
        const usersSnap = await db.collection('users').where('fcmToken', '!=', null).get();
        for (const userDoc of usersSnap.docs) {
            const uid = userDoc.id;
            const fcmToken = userDoc.data().fcmToken;

            // Holiday wale din ignore
            const holSnap = await db.collection('users').doc(uid).collection('holidays').where('date', '==', dateStr).get();
            if (!holSnap.empty) continue;

            const subSnap = await db.collection('users').doc(uid).collection('subjects').get();
            let unmarkedCount = 0;

            for (const subDoc of subSnap.docs) {
                const sub = subDoc.data();
                const hasClassToday = sub.slots && sub.slots.some(s => s.day === dayName);
                if (!hasClassToday) continue;

                // Check karo kya aaj ka document mark hua hai
                const attDoc = await db.collection('users').doc(uid)
                                       .collection('subjects').doc(subDoc.id)
                                       .collection('attendance').doc(dateStr).get();

                if (!attDoc.exists) unmarkedCount++;
            }

            if (unmarkedCount > 0) {
                await sendPush(
                    fcmToken,
                    "📋 Attendance Still Pending!",
                    `You have ${unmarkedCount} unmarked classes for today! Tap to update before midnight.`,
                    "/"
                );
            }
        }
    } catch (err) {
        console.error("Night Nagging Cron Error:", err);
    }
});

// ==========================================================
// 4. POST-MIDNIGHT STICKY REMINDER (Subah 9:00 AM IST)
// ==========================================================
// Check kal ki date par entry skip toh nahi hui
cron.schedule('0 9 * * *', async () => {
    const yesterday = getISTTime(-1); // -1 day = KAL
    console.log(`⚠️ [Post-Midnight Check] Inspecting missed records for ${yesterday.dateStr}...`);

    try {
        const usersSnap = await db.collection('users').where('fcmToken', '!=', null).get();
        for (const userDoc of usersSnap.docs) {
            const uid = userDoc.id;
            const fcmToken = userDoc.data().fcmToken;

            // Kal Holiday tha toh ignore
            const holSnap = await db.collection('users').doc(uid).collection('holidays').where('date', '==', yesterday.dateStr).get();
            if (!holSnap.empty) continue;

            const subSnap = await db.collection('users').doc(uid).collection('subjects').get();
            let unmarkedSubjects = [];

            for (const subDoc of subSnap.docs) {
                const sub = subDoc.data();
                const hadClass = sub.slots && sub.slots.some(s => s.day === yesterday.dayName);
                if (!hadClass) continue;

                const attDoc = await db.collection('users').doc(uid)
                                       .collection('subjects').doc(subDoc.id)
                                       .collection('attendance').doc(yesterday.dateStr).get();

                if (!attDoc.exists) unmarkedSubjects.push(sub.name);
            }

            if (unmarkedSubjects.length > 0) {
                await sendPush(
                    fcmToken,
                    `⚠️ MISSING RECORD: [${yesterday.dateStr}]`,
                    `You forgot to mark attendance for ${unmarkedSubjects.join(", ")} yesterday. Update it now!`,
                    "/"
                );
            }
        }
    } catch (err) {
        console.error("Post-Midnight Cron Error:", err);
    }
});