const admin = require('firebase-admin');
const cron = require('node-cron');

// 1. Apni Firebase Admin Key import karo
// (Dhyan rakhna ki file ka naam exact yahi ho aur same folder mein ho)
const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
// 2. Firebase Admin Initialize karo
admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
});

const db = admin.firestore();

console.log("🚀 Soumyajit's Backend Server is UP and Running!");
console.log("⏳ Waiting for cron jobs to check classes...");

// 3. Har 1 minute baad chalne wala Cron Job ('* * * * *')
cron.schedule('* * * * *', async () => {
    try {
        // Current Time nikalna (IST - Indian Standard Time)
        const now = new Date();
        const currentOptions = { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false };
        const currentTime = new Intl.DateTimeFormat('en-US', currentOptions).format(now); // format: "14:30"
        
        // Aaj ka din nikalna (e.g., "Monday")
        const dayOptions = { timeZone: 'Asia/Kolkata', weekday: 'long' };
        const todayName = new Intl.DateTimeFormat('en-US', dayOptions).format(now);

        console.log(`[${currentTime}] Checking schedule for ${todayName}...`);

        // 4. Firestore se saare users ko fetch karna jinke paas fcmToken hai
        const usersSnapshot = await db.collection('users').where('fcmToken', '!=', null).get();

        if (usersSnapshot.empty) {
            console.log("Koi active users/tokens nahi mile.");
            return;
        }

        // Har user ke liye loop chalayenge
        usersSnapshot.forEach(async (userDoc) => {
            const userData = userDoc.data();
            const fcmToken = userData.fcmToken;
            const uid = userDoc.id;

            // ⚠️ IMPORTANT: Yahan tumhe apne database ke hisaab se subjects fetch karne hain
            // Main assume kar raha hoon ki tumhari 'subjects' collection users ke andar hi hai ya alag hai
            // Niche wali line ko apne Firestore structure ke hisaab se adjust kar lena:
            const subjectsSnapshot = await db.collection('subjects').where('uid', '==', uid).get(); 

            subjectsSnapshot.forEach((subDoc) => {
                const subject = subDoc.data();
                
                if (subject.slots && subject.slots.length > 0) {
                    subject.slots.forEach(async (slot) => {
                        if (slot.day === todayName) {
                            
                            // Class start hone ka time (e.g. "09:30")
                            const [startH, startM] = slot.startTime.split(':').map(Number);
                            
                            // 10 Minute pehle ka time calculate karna
                            let notifyH = startH;
                            let notifyM = startM - 10;
                            if (notifyM < 0) {
                                notifyM += 60;
                                notifyH -= 1;
                            }
                            
                            // Formatting target time back to "HH:MM"
                            const targetTime = `${String(notifyH).padStart(2, '0')}:${String(notifyM).padStart(2, '0')}`;

                            // Agar current time aur 10-min pehle wala time match ho gaya!
                            if (currentTime === targetTime) {
                                console.log(`⏰ Time to notify ${uid} for ${subject.name}!`);

                                const payload = {
                                    notification: {
                                        title: `⏳ ${subject.name} starts in 10 mins!`,
                                        body: `📍 Classroom: ${subject.classroom || slot.classroom} | 👨‍🏫 By ${subject.teacher}`
                                    },
                                    token: fcmToken
                                };

                                // 5. FCM ke through Push Notification Bhejna
                                try {
                                    const response = await admin.messaging().send(payload);
                                    console.log("✅ Notification Sent Successfully:", response);
                                } catch (error) {
                                    console.error("❌ Notification Bhejne mein Error:", error);
                                }
                            }
                        }
                    });
                }
            });
        });

    } catch (error) {
        console.error("Cron Job Error:", error);
    }
});