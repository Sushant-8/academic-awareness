firebase.initializeApp({
  apiKey: "AIzaSyCnPkqkzK54u0gXNiyAsy0CK5kBsrzaTEg",
  authDomain: "academic-awareness.firebaseapp.com",
  projectId: "academic-awareness"
});

const db = firebase.firestore();
let courseNameMap = {}; 

// =====================
// WORKLOAD CALCULATION
// =====================
async function updateWorkloadStatus() {
  try {
    const now = new Date();
    const nextWeek = new Date();
    nextWeek.setDate(now.getDate() + 7);
    let totalPoints = 0;

    const eventSnap = await db.collection("events").get();
    eventSnap.forEach(doc => {
      const e = doc.data();
      const eDate = new Date(e.date + "T00:00:00");
      if (eDate >= now && eDate <= nextWeek) {
        if (e.type === "Exam") totalPoints += 30;
        else if (e.type === "Quiz") totalPoints += 15;
        else if (e.type === "Assignment") totalPoints += 5;
        else if (e.type === "Lab") totalPoints += 2;
      }
    });

    const lectureSnap = await db.collection("lectures").get();
    totalPoints += lectureSnap.size * 1;

    const statusEl = document.getElementById("workloadStatus");
    const progressEl = document.getElementById("loadProgressBar");

    let status = "CHILL";
    let percent = Math.min((totalPoints / 80) * 100, 100);

    if (totalPoints > 50) status = "CRITICAL";
    else if (totalPoints > 25) status = "MODERATE";

    if (statusEl) statusEl.textContent = status;

    if (progressEl) {
      progressEl.style.width = percent + "%";

      // 🔥 make the bar visible + colored based on workload
      progressEl.style.background =
        totalPoints > 50 ? "#dc3545" :
        totalPoints > 25 ? "#ffc107" :
        "#28a745";
    }

  } catch (err) {
    console.error("Workload calc error:", err);
  }
}


// =====================
// COURSES DROPDOWN + UI
// =====================
db.collection("courses").onSnapshot(snap => {
  const courseSelect = document.getElementById("courseSelect");
  const lectureCourseSelect = document.getElementById("lectureCourseSelect");
  const courseList = document.getElementById("courseList");

  if (!courseSelect || !lectureCourseSelect || !courseList) return;

  courseSelect.innerHTML = lectureCourseSelect.innerHTML = `<option value="">Select course</option>`;
  courseList.innerHTML = "";
  courseNameMap = {};

  snap.forEach(d => {
    const c = d.data();
    courseNameMap[c.code] = c.name;
    courseSelect.innerHTML += `<option value="${c.code}">${c.code} — ${c.name}</option>`;
    lectureCourseSelect.innerHTML += `<option value="${c.code}">${c.code}</option>`;
    courseList.innerHTML += `
      <li style="display:flex; justify-content:space-between; align-items:center;">
        <span><strong>${c.code}</strong> — ${c.name}</span>
        <button class="delete" onclick="deleteCourse('${c.code}')">Delete</button>
      </li>`;
  });

  courseSelect.innerHTML += `<option value="__ADD__" style="color:blue;">+ Add new course</option>`;
  updateWorkloadStatus();
});

// ✅ ADDED HANDLER FOR INLINE ADD COURSE
document.getElementById("courseSelect").addEventListener("change", e => {
  if (e.target.value === "__ADD__") {
    document.getElementById("inlineAddCourse").style.display = "block";
    e.target.value = "";
  }
});

// =====================
// DELETE COURSE LOGIC
// =====================
async function deleteCourse(code) {
  try {
    const confirmDel = confirm(`Delete ${code}?`);
    if (!confirmDel) return;

    const evSnap = await db.collection("events").where("courseCode","==",code).get();
    evSnap.forEach(d => d.ref.delete());

    const lecSnap = await db.collection("lectures").where("courseCode","==",code).get();
    lecSnap.forEach(d => d.ref.delete());

    await db.collection("courses").doc(code).delete();
  } catch (err) {
    console.error("Course delete error:", err);
  }
}

// =====================
// ADD DEADLINE/EVENT
// =====================
async function addEvent() {
  try {
    const code = document.getElementById("courseSelect").value;
    const type = document.getElementById("type").value;
    const date = document.getElementById("date").value;
    const time = document.getElementById("time").value;

    if (!code || !date || code === "__ADD__") return alert("Select valid course + date");

    await db.collection("events").add({ courseCode: code, type, date, time });

    if (type === "Lab" && time) {
      const eventDateObj = new Date(date + "T00:00:00");
      const day = eventDateObj.toLocaleDateString('en-US', { weekday: 'short' });

      let [h, m] = time.split(':').map(Number);
      let total = h * 60 + m + 120;
      let endTime = `${String(Math.floor(total/60)%24).padStart(2,'0')}:${String(total%60).padStart(2,'0')}`;

      await db.collection("lectures").add({ courseCode: code, weekday: day, startTime: time, endTime: endTime, venue: "Lab Complex" });
    }
  } catch (err) {
    console.error("Add event error:", err);
  }
}

// =====================
// TIMETABLE RENDERING
// =====================
function loadTodayLectures() {
  const day = new Date().toString().slice(0,3);
  const timetable = document.getElementById("timetable");
  const dayLabel = document.getElementById("dayLabel");
  if (!timetable || !dayLabel) return;

  dayLabel.textContent = day;

  db.collection("lectures").where("weekday","==",day).onSnapshot(snap => {
    let lectures = [];
    snap.forEach(d => lectures.push({ id: d.id, ...d.data() }));
    lectures.sort((a,b) => a.startTime.localeCompare(b.startTime));

    timetable.innerHTML = lectures.length ? "" : "No lectures today.";
    lectures.forEach(l => {
      const cName = courseNameMap[l.courseCode] || "";
      timetable.innerHTML += `
        <div class="event-card">
          <div class="row-container">
            <div class="main-info">
              <span class="code-name"><strong>${l.courseCode}</strong> · ${cName}</span>
              <span class="time-badge">${l.startTime} — ${l.endTime}</span>
              ${l.venue ? `<span class="venue-badge">📍 ${l.venue}</span>` : ''}
            </div>
            <button class="delete" onclick="deleteLecture('${l.id}')">Delete</button>
          </div>
        </div>`;
    });
  });
}

function deleteLecture(id) {
  if(confirm("Delete this session?")) {
    db.collection('lectures').doc(id).delete().then(() => {
      const grid = document.getElementById("weeklyGrid");
      if(grid && grid.style.display === "grid") renderFullWeek();
    });
  }
}

// =====================
// ICS EXPORT (Calendar)
// =====================
async function exportToICS() {
  try {
    const snap = await db.collection("events").get();
    let ics = "BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//Academic Awareness//NONSGML v1.0//EN\n";

    snap.forEach(doc => {
      const e = doc.data();
      const dateStr = e.date.replace(/-/g,"");
      const timeStr = e.time ? e.time.replace(/:/g,"")+"00" : "000000";
      ics += "BEGIN:VEVENT\n";
      ics += `SUMMARY:${e.courseCode} ${e.type}\n`;
      ics += `DTSTART:${dateStr}T${timeStr}\n`;
      ics += "END:VEVENT\n";
    });

    ics += "END:VCALENDAR";

    const blob = new Blob([ics],{ type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "Academic_Deadlines.ics";
    a.click();
  } catch (err) {
    console.error("ICS export error:", err);
  }
}

// ====== DEADLINES & LIST VIEW FIXED ======
db.collection("events").onSnapshot(snap => {
  const sections = {
    today: document.getElementById("today"),
    week: document.getElementById("week"),
    later: document.getElementById("later"),
    past: document.getElementById("past")
  };
  if (!sections.today || !sections.week || !sections.later || !sections.past) return;

  // Clear lists
  Object.values(sections).forEach(ul => ul.innerHTML = "");

  const now = new Date();
  now.setHours(0,0,0,0);

  let allEvents = [];
  snap.forEach(d => allEvents.push({ id: d.id, ...d.data() }));

  // Sort chronologically
  allEvents.sort((a,b) => new Date(a.date+" "+(a.time||"00:00")) - new Date(b.date+" "+(b.time||"00:00")));

  let laterCount = 0;
  const laterCourses = new Set();

  allEvents.forEach(e => {
    const eventDate = new Date(e.date + "T00:00:00");
    const diffDays = (eventDate - now) / 86400000;
    const dayName = eventDate.toLocaleDateString('en-US', { weekday: 'short' });
    const dayNum = String(eventDate.getDate()).padStart(2,'0');
    const monthName = eventDate.toLocaleDateString('en-US', { month: 'short' });
    const yearNum = eventDate.getFullYear();
    const formattedDate = `${dayNum}-${monthName}-${yearNum}`;

    const courseName = courseNameMap[e.courseCode] || "";
    const listHTML = `
      <li class="type-${e.type.toLowerCase()}" data-course="${e.courseCode}">
        <div class="row-container">
          <div class="main-info">
            <span class="code-name"><strong>${e.courseCode}</strong> · ${courseName}</span>
            <span class="event-tag">${e.type}</span>
            <span class="date-display">${dayName}, ${formattedDate} ${e.time||""}</span>
          </div>
          <button class="delete" onclick="deleteEvent('${e.id}')">Delete</button>
        </div>
      </li>`;

    if (diffDays < 0) {
      sections.past.innerHTML += listHTML;
    } else if (diffDays === 0) {
      sections.today.innerHTML += listHTML;
    } else if (diffDays <= 7) {
      sections.week.innerHTML += listHTML;
    } else {
      sections.later.innerHTML += listHTML;
      laterCount++;
      laterCourses.add(e.courseCode);
    }
  });

  // ===== LATER FILTER DROPDOWN FIXED =====
  const filterDropdown = document.getElementById("courseFilter");
  if (filterDropdown) {
    if (laterCount > 5) {
      filterDropdown.style.display = "block";
      filterDropdown.innerHTML = '<option value="all">All Courses</option>';
      laterCourses.forEach(code => filterDropdown.innerHTML += `<option value="${code}">${code}</option>`);
    } else {
      filterDropdown.style.display = "none";
    }
  }

  updateWorkloadStatus();
});

// Delete event function
function deleteEvent(id) {
  if(confirm("Delete this deadline?")) {
    db.collection("events").doc(id).delete();
  }
}

// ===== TIMETABLE FULL WEEK FIXED =====
async function renderFullWeek() {
  const grid = document.getElementById("weeklyGrid");
  if(!grid) return;

  const days = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
  grid.innerHTML = "";
  days.forEach(d => grid.innerHTML += `<div class="day-cell" id="grid-${d}"><strong>${d}</strong><hr></div>`);

  const lecSnap = await db.collection("lectures").get();
  lecSnap.forEach(doc => {
    const l = doc.data();
    const cell = document.getElementById(`grid-${l.weekday}`);
    // ✅ UPGRADED: Added delete (×) button to each lecture card
    if (cell) {
      const card = document.createElement("div");
      card.className = "mini-card";
      card.innerHTML = `
        <div class="row-container">
          <div>
            <strong>${l.courseCode}</strong><br>
            <span>${l.startTime} — ${l.endTime || ""}</span>
          </div>
          <button class="delete" style="background:none; color:#dc3545; font-size:16px; padding:0 4px;"
                  onclick="deleteLecture('${doc.id}')">×</button>
        </div>`;
      cell.appendChild(card);
    }
  });
}

// =====================
// INITIAL LOAD
// =====================
document.addEventListener("DOMContentLoaded", () => {
  updateWorkloadStatus();
  
  // call the right function name
  loadTodayLectures(); 
  
  // Keep UI alive after load
  const listViewBtn = document.getElementById("listViewBtn");
  if (listViewBtn) listViewBtn.click();
});

document.getElementById("timetableViewBtn").onclick = () => {
  document.getElementById("eventInputSection").style.display = "none";
  document.getElementById("listView").style.display = "none";
  document.getElementById("timetableView").style.display = "block";
  loadTodayLectures();
};

document.getElementById("listViewBtn").onclick = () => {
  document.getElementById("eventInputSection").style.display = "flex";
  document.getElementById("listView").style.display = "block";
  document.getElementById("timetableView").style.display = "none";
};

document.getElementById("lectureExpandBtn").onclick = () => {
  const f = document.getElementById("lectureForm");
  f.style.display = f.style.display === "none" ? "block" : "none";
};

document.getElementById("fullWeekBtn").onclick = () => {
  const g = document.getElementById("weeklyGrid");
  g.style.display = g.style.display === "none" ? "grid" : "none";
  if (g.style.display === "grid") renderFullWeek();
};

document.getElementById("lectureStart").addEventListener("change", function () {
  if (!this.value) return;
  let [h, m] = this.value.split(":").map(Number);
  let total = h * 60 + m + 50;
  document.getElementById("lectureEnd").value =
    String(Math.floor(total / 60) % 24).padStart(2, "0") +
    ":" +
    String(total % 60).padStart(2, "0");
});

async function addCourseInline() {
  try {
    const codeEl = document.getElementById("inlineCourseCode");
    const nameEl = document.getElementById("inlineCourseName");

    if (!codeEl || !nameEl) return alert("Course input elements missing!");
    
    let code = codeEl.value.trim().toUpperCase();
    let name = nameEl.value.trim();

    if (!code || !name) return alert("Enter course code and name!");

    // Save to Firestore
    await db.collection("courses").doc(code).set({ code, name });

    codeEl.value = "";
    nameEl.value = "";
    document.getElementById("inlineAddCourse").style.display = "none";
  } catch (err) {
    console.error("Inline add course error:", err);
    alert("Failed to save course. Check console.");
  }
}

async function addLecture() {
  try {
    const cSel = document.getElementById("lectureCourseSelect");
    const dSel = document.getElementById("lectureDay");
    const sEl  = document.getElementById("lectureStart");
    const eEl  = document.getElementById("lectureEnd");
    const vEl  = document.getElementById("lectureVenue");

    if (!cSel || !dSel || !sEl || !eEl) return alert("Lecture form elements missing!");

    const courseCode = cSel.value.trim().toUpperCase();
    const weekday = dSel.value.trim(); // Mon/Tue/...
    const startTime = sEl.value.trim();
    const endTime = eEl.value.trim();
    const venue = vEl.value.trim();

    if (!courseCode || !weekday || !startTime || !endTime) {
      return alert("Fill Course, Day, Start, End!");
    }

    await db.collection("lectures").add({
      courseCode,
      weekday,
      startTime,
      endTime,
      venue: venue || ""
    });

    // Close form
    document.getElementById("lectureForm").style.display = "none";
  } catch (err) {
    console.error("Add lecture error:", err);
    alert("Failed to save lecture. Check console.");
  }
}

// ===== DARK MODE TOGGLE =====
document.getElementById("themeToggle").addEventListener("click", () => {
  document.body.classList.toggle("dark-mode");
});

async function cleanupOldEvents() {
  const now = new Date();
  const snap = await db.collection("events").get();
  
  snap.forEach(doc => {
    const e = doc.data();
    const eventDate = new Date(e.date);
    const diffDays = (now - eventDate) / 86400000;
    
    if (diffDays > 14) {
      db.collection("events").doc(doc.id).delete();
    }
  });
}

// Run cleanup on load
document.addEventListener("DOMContentLoaded", () => {
  cleanupOldEvents();
});

document.getElementById("themeToggle").addEventListener("click", () => {
  document.body.classList.toggle("dark-mode");
  const btn = document.getElementById("themeToggle");
  btn.textContent = document.body.classList.contains("dark-mode") ? "☀️" : "🌙";
});
document.getElementById("themeToggle").addEventListener("click", () => {
  document.body.classList.toggle("dark-mode");
  const btn = document.getElementById("themeToggle");
  btn.textContent = document.body.classList.contains("dark-mode") ? "☀️" : "🌙";
});
