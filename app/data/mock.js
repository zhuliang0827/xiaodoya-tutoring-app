/* 由 mock.json 自动生成，勿手改 */
window.MOCK = {
  "schemaVersion": 1,
  "student": {
    "id": "stu_duoduo",
    "name": "朵朵",
    "grade": 3,
    "avatar": "bean",
    "streak": 12
  },
  "courses": [
    {
      "id": "c_chinese_01",
      "subject": "chinese",
      "char": "语",
      "title": "语文 · 阅读理解",
      "teacher": "李老师",
      "offsetMinutes": -90,
      "duration": 45,
      "status": "ended",
      "color": "teal"
    },
    {
      "id": "c_math_01",
      "subject": "math",
      "char": "数",
      "title": "数学 · 分数应用题",
      "lesson": 12,
      "teacher": "王老师",
      "offsetMinutes": 30,
      "duration": 60,
      "status": "upcoming",
      "room": "教室 302",
      "color": "pink",
      "preview": "课前预习 · 线段图示范 3 min",
      "tutorYears": 10,
      "tutorRating": "4.9"
    },
    {
      "id": "c_english_01",
      "subject": "english",
      "char": "英",
      "title": "英语 · 自然拼读",
      "teacher": "Miss Chen",
      "offsetMinutes": 270,
      "duration": 45,
      "status": "upcoming",
      "color": "yellow"
    }
  ],
  "goals": [
    {
      "id": "g_01",
      "courseId": "c_math_01",
      "text": "理解“单位 1”的含义",
      "done": true
    },
    {
      "id": "g_02",
      "courseId": "c_math_01",
      "text": "会用线段图分析数量关系",
      "done": true
    },
    {
      "id": "g_03",
      "courseId": "c_math_01",
      "text": "独立解答 3 道进阶应用题",
      "done": false
    }
  ],
  "report": {
    "weekOffset": 0,
    "hours": 8.5,
    "hoursDelta": 1.5,
    "completion": 92,
    "mastery": {
      "math": 85,
      "chinese": 92,
      "english": 78
    },
    "wrongPending": 6,
    "checkinDays": 5
  },
  "wrongItems": [
    {
      "id": "w_01",
      "subject": "math",
      "title": "分数应用题 · 单位 1 辨析",
      "pending": 3
    },
    {
      "id": "w_02",
      "subject": "chinese",
      "title": "阅读理解 · 概括段意",
      "pending": 2
    },
    {
      "id": "w_03",
      "subject": "english",
      "title": "自然拼读 · 长元音",
      "pending": 1
    }
  ],
  "teacherNotes": [
    {
      "id": "n_01",
      "teacher": "王老师",
      "offsetDays": -1,
      "text": "朵朵这周线段图画得很清楚，分数题思路进步很大！继续保持！"
    }
  ],
  "copy": {
    "brand": "小豆芽",
    "greeting": "今天也要加油鸭！",
    "progressTitle": "今日任务进度",
    "progressNote": "再完成 2 节课，就能集齐今日星星 ✦",
    "scheduleTitle": "今日课表",
    "streakText": "连续打卡 12 天！",
    "classNav": "课程详情",
    "classSubtitle": "三年级 · 秋季数学培优班",
    "classPrep": "带好练习本和彩色笔，课前 5 分钟进入教室～",
    "classCta": "进入课堂  →",
    "goalsTitle": "本节课目标",
    "reportTitle": "本周成长报告",
    "masteryTitle": "各科掌握度",
    "noteTitle": "王老师的话"
  }
};
