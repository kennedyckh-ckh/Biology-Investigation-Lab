import zlib from "node:zlib";
import { DatabaseSync } from "node:sqlite";
const BASE = process.env.BASE || "http://localhost:3100";
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const HINT_PDF = Buffer.from("JVBERi0xLjMKJZOMi54gUmVwb3J0TGFiIEdlbmVyYXRlZCBQREYgZG9jdW1lbnQgKG9wZW5zb3VyY2UpCjEgMCBvYmoKPDwKL0YxIDIgMCBSIC9GMiAzIDAgUgo+PgplbmRvYmoKMiAwIG9iago8PAovQmFzZUZvbnQgL0hlbHZldGljYSAvRW5jb2RpbmcgL1dpbkFuc2lFbmNvZGluZyAvTmFtZSAvRjEgL1N1YnR5cGUgL1R5cGUxIC9UeXBlIC9Gb250Cj4+CmVuZG9iagozIDAgb2JqCjw8Ci9CYXNlRm9udCAvSGVsdmV0aWNhLUJvbGQgL0VuY29kaW5nIC9XaW5BbnNpRW5jb2RpbmcgL05hbWUgL0YyIC9TdWJ0eXBlIC9UeXBlMSAvVHlwZSAvRm9udAo+PgplbmRvYmoKNCAwIG9iago8PAovQ29udGVudHMgOCAwIFIgL01lZGlhQm94IFsgMCAwIDU5NS4yNzU2IDg0MS44ODk4IF0gL1BhcmVudCA3IDAgUiAvUmVzb3VyY2VzIDw8Ci9Gb250IDEgMCBSIC9Qcm9jU2V0IFsgL1BERiAvVGV4dCAvSW1hZ2VCIC9JbWFnZUMgL0ltYWdlSSBdCj4+IC9Sb3RhdGUgMCAvVHJhbnMgPDwKCj4+IAogIC9UeXBlIC9QYWdlCj4+CmVuZG9iago1IDAgb2JqCjw8Ci9QYWdlTW9kZSAvVXNlTm9uZSAvUGFnZXMgNyAwIFIgL1R5cGUgL0NhdGFsb2cKPj4KZW5kb2JqCjYgMCBvYmoKPDwKL0F1dGhvciAoYW5vbnltb3VzKSAvQ3JlYXRpb25EYXRlIChEOjIwMjYxMjA1MDI1OTU1KzAwJzAwJykgL0NyZWF0b3IgKGFub255bW91cykgL0tleXdvcmRzICgpIC9Nb2REYXRlIChEOjIwMjYxMjA1MDI1OTU1KzAwJzAwJykgL1Byb2R1Y2VyIChSZXBvcnRMYWIgUERGIExpYnJhcnkgLSBcKG9wZW5zb3VyY2VcKSkgCiAgL1N1YmplY3QgKHVuc3BlY2lmaWVkKSAvVGl0bGUgKHVudGl0bGVkKSAvVHJhcHBlZCAvRmFsc2UKPj4KZW5kb2JqCjcgMCBvYmoKPDwKL0NvdW50IDEgL0tpZHMgWyA0IDAgUiBdIC9UeXBlIC9QYWdlcwo+PgplbmRvYmoKOCAwIG9iago8PAovRmlsdGVyIFsgL0FTQ0lJODVEZWNvZGUgL0ZsYXRlRGVjb2RlIF0gL0xlbmd0aCAzNjYKPj4Kc3RyZWFtCkdhczMwXytxajQmLWgmUzpbb09XQk9yXENQYWBkYicsLUFZJGNkKiVZaElvTUcuJl4wXWtgTyYmZ145RzBcY1RhYlolc2UqbXBSaSMlZUxXTnJnTVs+WE9JRSZgYTw4RW1XQklMbnEvTjsxLEknSTcsai8zImFQS1AibSxXL3RQZCltIy1rb0tmKVxdXClkJEk0NTwoUm1jUkIoR0thRk9RQyFdKk9CMlxKRG5NLkw0Xy9HaUdJQm83PmJTSGRHUkZJOkJQXmdlSm1EbGVIc2gqQSpwaEZbXWslckgkM1AlYUtoRC1HTikmLWtFQ2k0WmNhOUYoX0k8QG5scFNVaD4tQ2gobkBbVCpcXWpVIjElWEByNycyaTsnPCRrbGJAbCMtOW88XlZYLktcVjoyKW9QTjcqbmlqXmxdcUIyJjIuQF5hVkY6OjRNLypMVGQtQyg/YShnYmkjdGddXWdlXk1pZ1slKSliZD8pYih+PmVuZHN0cmVhbQplbmRvYmoKeHJlZgowIDkKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDYxIDAwMDAwIG4gCjAwMDAwMDAxMDIgMDAwMDAgbiAKMDAwMDAwMDIwOSAwMDAwMCBuIAowMDAwMDAwMzIxIDAwMDAwIG4gCjAwMDAwMDA1MjQgMDAwMDAgbiAKMDAwMDAwMDU5MiAwMDAwMCBuIAowMDAwMDAwODUzIDAwMDAwIG4gCjAwMDAwMDA5MTIgMDAwMDAgbiAKdHJhaWxlcgo8PAovSUQgCls8YTE2N2JlYmE5MjNkNzFmOTU1MGM0OTU3NTcxMTBjMGQ+PGExNjdiZWJhOTIzZDcxZjk1NTBjNDk1NzU3MTEwYzBkPl0KJSBSZXBvcnRMYWIgZ2VuZXJhdGVkIFBERiBkb2N1bWVudCAtLSBkaWdlc3QgKG9wZW5zb3VyY2UpCgovSW5mbyA2IDAgUgovUm9vdCA1IDAgUgovU2l6ZSA5Cj4+CnN0YXJ0eHJlZgoxMzY4CiUlRU9GCg==", "base64");
let pass = 0; const fails = [];
const ok = (label, cond, extra="") => { if (cond) { pass++; console.log("  ok  ", label); } else { fails.push(label); console.log("  FAIL", label, extra); } };
function actor(){ return { cookies:{} }; }
async function api(who, method, path, body, raw) {
  const headers = { Cookie: Object.entries(who.cookies).map(([k,v])=>`${k}=${v}`).join("; ") };
  if (method !== "GET") headers["Content-Type"] = raw ? "application/octet-stream" : "application/json";
  const res = await fetch(BASE + "/api" + path, { method, headers, body: method === "GET" ? undefined : (raw ?? JSON.stringify(body ?? {})), redirect: "manual" });
  for (const c of res.headers.getSetCookie?.() ?? []) { const [kv]=c.split(";"); const i=kv.indexOf("="); const k=kv.slice(0,i); const v=decodeURIComponent(kv.slice(i+1)); if (/Max-Age=0/.test(c)||v==="") delete who.cookies[k]; else who.cookies[k]=v; }
  const buf = Buffer.from(await res.arrayBuffer());
  let json=null; try { json=JSON.parse(buf.toString()); } catch {}
  return { status: res.status, json, buf, text: buf.toString(), headers: res.headers };
}
function unzip(buf) {
  const files = {};
  let i = 0;
  while (i < buf.length - 4) {
    if (buf.readUInt32LE(i) !== 0x04034b50) { i++; continue; }
    const method = buf.readUInt16LE(i+8), size = buf.readUInt32LE(i+18), nameLen = buf.readUInt16LE(i+26), extra = buf.readUInt16LE(i+28);
    const name = buf.toString("utf8", i+30, i+30+nameLen);
    const data = buf.subarray(i+30+nameLen+extra, i+30+nameLen+extra+size);
    files[name] = method === 8 ? zlib.inflateRawSync(data) : data;
    i += 30 + nameLen + extra + size;
  }
  return files;
}
const t = actor(); const s = actor(); const s2 = actor();
const login = await api(t,"POST","/auth/login",{email:"teacher1@school.test",password:"Teacher1!demo"});
ok("teacher login", login.status===200);
const created = await api(t,"POST","/teacher/sessions",{title:"Custom parts test"});
const sid = created.json.id;
const detail = (await api(t,"GET",`/teacher/sessions/${sid}`)).json;
ok("new part has default title", detail.parts[0].title === "Part 1: Designing the Investigation");
ok("new part defaults to group entries", detail.parts[0].entryMode === "group");
ok("auto-marking starts switched off", detail.automarkEnabled===false);
ok("new session defaults to Group 1 and Group 2", detail.groups[0].name === "Group 1" && detail.groups[1].name === "Group 2");
ok("Part 1 starts with the new entry tags", detail.parts[0].entryTags[0] === "Overall design" && detail.parts[0].entryTags.includes("Reliability"));
ok("Part 1 starts with the design hints", detail.parts[0].tagHints.length === 8 && detail.parts[0].tagHints[0].tag === "Overall design");
ok("Part 1 starts with the new critique prompts", detail.parts[0].critiquePrompts.some((p) => p.label === "Improve the accuracy of the data"));
ok("Part 3 starts with Limitation, Error, Improvement", detail.parts[2].entryTags.join(",") === "Limitation,Error,Improvement");
const save = await api(t,"PUT",`/teacher/sessions/${sid}/parts/1`,{
  title:"Team Design Lab", entryMode:"individual", instructions:"Design it.",
  questions:[
    {text:"Which one is the control variable?",type:"mc",options:["Water volume","Towel type","Time"],correct:[0],criterion:"Criterion B1"},
    {text:"A control variable is kept the same.",type:"tf",correct:[0]},
    {text:"Which are measured in grams?",type:"checkbox",options:["Mass of water","Time","Volume"],correct:[0]},
    {text:"Say why you repeat the trial.",type:"short",allowPhoto:true},
    {text:"Explain your design in detail.",type:"long"},
    {text:"Attach a photo of your setup.",type:"photo"},
  ],
  instructionBlocks:[{title:"Plan",text:"Write your plan.",webLink:"",questions:[{text:"What will you change?",type:"mc",options:["Towel","Water"]}]}]
});
ok("part customisation saves", save.status===200);
const d2 = save.json.parts[0];
ok("custom part title returned", d2.title === "Team Design Lab");
ok("individual mode returned", d2.entryMode === "individual");
ok("MC question keeps options", d2.questions[0].type==="mc" && d2.questions[0].options.length===3);
ok("question keeps its criterion tag", d2.questions[0].criterion==="Criterion B1");
ok("TF question kept", d2.questions[1].type==="tf");
const savedQs = d2.questions;
ok("checkbox question keeps choices and key", savedQs[2].type==="checkbox" && savedQs[2].correct?.[0]===0);
ok("short answer question kept", savedQs[3].type==="short");
ok("extended response question kept", savedQs[4].type==="long");
ok("photo-only question kept", savedQs[5].type==="photo");
ok("photo is opt-in per question", savedQs[3].allowPhoto===true && !savedQs[0].allowPhoto);
const bad = await api(t,"PUT",`/teacher/sessions/${sid}/parts/1`,{title:"x",instructions:"",webLink:"",questions:[{text:"Bad",type:"mc",options:["one"]}],instructionBlocks:[]});
ok("MC needs two choices", bad.status===400);

const code = (await api(t,"GET",`/teacher/sessions/${sid}`)).json.joinCode;
const gid = (await api(t,"GET",`/teacher/sessions/${sid}`)).json.groups[0].id;
const j1 = await api(s,"POST","/student/join",{code,name:"Ann",class:"8A",classNo:"1",groupId:gid});
ok("student joins", j1.status===200);
const j2 = await api(s2,"POST","/student/join",{code,name:"Ben",class:"8A",classNo:"2",groupId:gid});
ok("second student joins", j2.status===200);
const state = (await api(s,"GET","/student/state")).json;
ok("student sees custom title", state.parts[0].title==="Team Design Lab");
ok("student sees individual mode", state.parts[0].entryMode==="individual");
ok("student sees question formats", state.parts[0].questions[0].type==="mc");
ok("student sees the criterion tag", state.parts[0].questions[0].criterion==="Criterion B1");
ok("Part 1 starter hints are visible", state.parts[0].designTagHints?.length === 8);
ok("photo-only question reaches the student", state.parts[0].questions[5].type==="photo");
await api(s,"POST","/student/entries",{part:1,tag:"Overall design",body:"Ann's private aim"});
await api(s2,"POST","/student/entries",{part:1,tag:"Overall design",body:"Ben's private aim"});
const annEntries = (await api(s,"GET","/student/entries?part=1")).json;
ok("individual mode hides teammates' entries", annEntries.entries.length===1 && annEntries.entries[0].body.includes("Ann"));
ok("individual mode says so", annEntries.entryMode==="individual");
// Answers, immediate marking and scores.
const qkeys = savedQs.map((q) => q.key);
ok("saved questions have stable keys", qkeys.every(Boolean) && new Set(qkeys).size === qkeys.length);
const ans1 = await api(s,"POST","/student/parts/1/answers",{key:qkeys[0],value:0});
ok("answers are not marked before the teacher enables auto-marking", ans1.status===200 && ans1.json.correct===null);
const enableMarking = await api(t,"PATCH",`/teacher/sessions/${sid}`,{automarkEnabled:true});
ok("teacher can enable auto-marking", enableMarking.status===200 && enableMarking.json.automarkEnabled===true);
const ans1Later = (await api(s,"GET","/student/entries?part=1")).json.answers[qkeys[0]];
ok("existing answers are marked once enabled", ans1Later.correct===true);
const ans2 = await api(s,"POST","/student/parts/1/answers",{key:qkeys[1],value:1});
ok("wrong TF answer is marked wrong", ans2.status===200 && ans2.json.correct===false);
const ans3 = await api(s,"POST","/student/parts/1/answers",{key:qkeys[2],value:[0]});
ok("checkbox answer is marked", ans3.status===200 && ans3.json.correct===true);
const ans4 = await api(s,"POST","/student/parts/1/answers",{key:qkeys[3],value:"Because one trial can be an outlier."});
ok("short answer is saved unmarked", ans4.status===200 && ans4.json.correct===null);
const ans5 = await api(s,"POST","/student/parts/1/answers",{key:qkeys[4],value:"A long explanation. ".repeat(20)});
ok("extended response is saved unmarked", ans5.status===200 && ans5.json.correct===null && String(ans5.json.value).length > 200);
const withPhoto = await api(s,"POST","/student/parts/1/answers",{key:qkeys[3],value:"Because one trial can be an outlier.",image:PNG});
ok("student can attach a photo to an answer", withPhoto.status===200 && withPhoto.json.hasPhoto===true);
const photo = await api(s,"GET",`/student/parts/1/answers/${encodeURIComponent(qkeys[3])}/image`);
ok("the question photo can be loaded", photo.status===200 && photo.headers.get("content-type")==="image/png");
const teacherAnswers = (await api(t,"GET",`/teacher/sessions/${sid}/students/${(await api(s,"GET","/student/state")).json.student.id}/parts/1/answers`)).json;
ok("teacher can review answers and photos", teacherAnswers.items.some((i) => i.key===qkeys[3] && i.hasPhoto && i.imageUrl));
ok("teacher answers show the criterion tag", teacherAnswers.items.some((i) => i.key===qkeys[0] && i.criterion==="Criterion B1"));
const photoOnly = await api(s,"POST","/student/parts/1/answers",{key:qkeys[5],value:"",image:PNG});
ok("photo-only question accepts a photo", photoOnly.status===200 && photoOnly.json.hasPhoto===true);
const photoRequired = await api(s,"POST","/student/parts/1/answers",{key:qkeys[5],value:""});
ok("photo-only question requires a photo", photoRequired.status===400 && photoRequired.json.error==="photo_required");
const deniedPhoto = await api(s,"POST","/student/parts/1/answers",{key:qkeys[0],value:0,image:PNG});
ok("a question without photo permission refuses a photo", deniedPhoto.status===400 && deniedPhoto.json.error==="photo_not_allowed");
const removePhoto = await api(s,"POST","/student/parts/1/answers",{key:qkeys[3],value:"Because one trial can be an outlier.",image:null});
ok("student can remove a question photo", removePhoto.status===200 && removePhoto.json.hasPhoto===false);
ok("removed question photo is gone", (await api(s,"GET",`/student/parts/1/answers/${encodeURIComponent(qkeys[3])}/image`)).status===404);
const badAnswer = await api(s,"POST","/student/parts/1/answers",{key:qkeys[0],value:9});
ok("out-of-range choice is rejected", badAnswer.status===400);
const storedAnswers = (await api(s,"GET","/student/entries?part=1")).json.answers;
ok("answers are returned to the student", storedAnswers[qkeys[0]].correct===true && storedAnswers[qkeys[3]].value.includes("outlier"));
const statusWithScores = (await api(t,"GET",`/teacher/sessions/${sid}/status`)).json;
const annScore = statusWithScores.groups.flatMap(g=>g.members).find(m=>m.name==="Ann").scores.find(x=>x.part===1);
ok("teacher sees the auto-marked score", annScore.graded===3 && annScore.correct===2 && annScore.answered>=3);

// Answer submission works while the timer is still running (no timer has even been set yet).
const answerSubmit = await api(s,"POST","/student/parts/1/answers/submit",{confirm:true});
ok("student can submit guiding-question answers early", answerSubmit.status===200 && answerSubmit.json.submission.status==="submitted");
const blockedAfterSubmit = await api(s,"POST","/student/parts/1/answers",{key:qkeys[3],value:"Changing after submission"});
ok("submitted answers are read-only", blockedAfterSubmit.status===403 && blockedAfterSubmit.json.error==="answers_submitted");
const teacherUnlockAnswers = await api(t,"POST",`/teacher/sessions/${sid}/students/${(await api(s,"GET","/student/state")).json.student.id}/parts/1/answers/unlock`);
ok("teacher can reopen submitted answers", teacherUnlockAnswers.status===200 && teacherUnlockAnswers.json.submission.status==="draft");
ok("answers can be edited after reopening", (await api(s,"POST","/student/parts/1/answers",{key:qkeys[3],value:"Edited after reopening"})).status===200);

// Answer tracking, teacher answers page and downloads.
const pasteText = "This answer was copied from an AI tool and pasted into the box. ".repeat(6);
const track = await api(s,"POST","/student/parts/1/question-activity",{key:qkeys[4],events:[{kind:"paste",chars:pasteText.length,text:pasteText},{kind:"typing",chars:12}]});
ok("question writing activity is recorded", track.status===200 && track.json.stored===2);
const allAnswers = (await api(t,"GET",`/teacher/sessions/${sid}/answers`)).json;
ok("teacher answers page lists student answers", allAnswers.items.some((i) => i.key===qkeys[0] && i.student==="Ann"));
ok("large pasted answers are flagged", allAnswers.items.some((i) => i.key===qkeys[4] && i.flags.includes("Pasted text")));
ok("teacher summary counts flagged responses", allAnswers.summary.flagged>=1);
const answersXlsx = await api(t,"GET",`/teacher/sessions/${sid}/export-answers.xlsx`);
ok("teacher can download all answers", answersXlsx.status===200 && answersXlsx.buf.subarray(0,2).toString()==="PK");

// Results page is hidden until the teacher shows it.
const hiddenResults = await api(s,"GET","/student/results");
ok("student results are hidden by default", hiddenResults.status===403 && hiddenResults.json.error==="results_hidden");
const showResults = await api(t,"PATCH",`/teacher/sessions/${sid}`,{resultsVisible:true});
ok("teacher can show the results page", showResults.status===200 && showResults.json.resultsVisible===true);
const myResults = (await api(s,"GET","/student/results")).json;
ok("student sees their own marked answers", myResults.parts[0].questions.length>=5 && myResults.parts[0].score.correct===2);
ok("results do not reveal the answer key", !("correctAnswer" in myResults.parts[0].questions[0]));

// Guiding-question answers can be shared and unshared on the class wall.
const shareAnswer = await api(t,"POST",`/teacher/sessions/${sid}/answer-shares`,{studentId:(await api(s,"GET","/student/state")).json.student.id,part:1,key:qkeys[0]});
ok("teacher can share an answer to the class wall", shareAnswer.status===200 && shareAnswer.json.shared===true);
const wallAnswers = (await api(s,"GET","/student/class")).json.answerShares;
ok("the shared answer appears on the class wall", wallAnswers.some((a) => a.question && a.answer===0));
const classmateReact = await api(s2,"PUT",`/student/answer-shares/${shareAnswer.json.shareId}/reaction`,{reaction:"like"});
ok("a classmate can react to a shared answer", classmateReact.status===200 && classmateReact.json.reactions.like===1);
const unshareAnswer = await api(t,"DELETE",`/teacher/sessions/${sid}/answer-shares/${shareAnswer.json.shareId}`);
ok("teacher can unshare a guiding answer", unshareAnswer.status===200);
ok("unshared answer leaves the class wall", (await api(s,"GET","/student/class")).json.answerShares.length===0);

// The class wall can be closed and reopened by the teacher.
const openWall = (await api(s,"GET","/student/class")).json;
ok("class wall starts open", openWall.closed===false);
const closeWall = await api(t,"PATCH",`/teacher/sessions/${sid}`,{classWallOpen:false});
ok("teacher can close the class wall", closeWall.status===200 && closeWall.json.classWallOpen===false);
ok("students see the class wall is closed", (await api(s,"GET","/student/class")).json.closed===true);
const openWallAgain = await api(t,"PATCH",`/teacher/sessions/${sid}`,{classWallOpen:true});
ok("teacher can open the class wall again", openWallAgain.status===200 && openWallAgain.json.classWallOpen===true);

const groupSubmit = await api(s,"POST","/student/submit",{part:1,confirm:true});
ok("group submission blocked in individual mode", groupSubmit.status===400);

const dl = await api(s,"GET","/student/download.docx?part=1");
ok("Word download succeeds", dl.status===200 && dl.headers.get("content-type").includes("wordprocessingml"));
const files = unzip(dl.buf);
ok("Word package is valid", !!files["word/document.xml"] && !!files["[Content_Types].xml"]);
const doc = files["word/document.xml"].toString();
ok("Word document contains the student's work", doc.includes("Ann&apos;s private aim") || doc.includes("Ann's private aim"));
ok("Word document has a title", doc.includes("Custom parts test"));

const answersDoc = await api(s,"GET","/student/download-answers.docx?part=1");
const answerFiles = answersDoc.status===200 ? unzip(answersDoc.buf) : {};
const answerXml = answerFiles["word/document.xml"]?.toString() ?? "";
ok("student can download their question answers as Word", answersDoc.status===200 && answerXml.includes("Which one is the control variable?") && answerXml.includes("Water volume") && answerXml.includes("Criterion B1"));

const teacherDoc = await api(t,"GET",`/teacher/sessions/${sid}/export-instructions.docx`);
const teacherFiles = teacherDoc.status===200 ? unzip(teacherDoc.buf) : {};
const teacherXml = teacherFiles["word/document.xml"]?.toString() ?? "";
ok("teacher can download all instructions in Word", teacherDoc.status===200 && !!teacherXml);
ok("Word instructions include parts, tasks and questions", teacherXml.includes("Team Design Lab") && teacherXml.includes("Plan") && teacherXml.includes("control variable"));
ok("Word instructions mark the answer key", teacherXml.includes("answer"));

// Import the exported Word file into a fresh session and verify the setup is rebuilt.
const importedSession = (await api(t,"POST","/teacher/sessions",{title:"Imported from Word"})).json;
const importRes = await fetch(`${BASE}/api/teacher/sessions/${importedSession.id}/import-instructions`,{
  method:"POST",
  headers:{Cookie:Object.entries(t.cookies).map(([k,v])=>`${k}=${v}`).join("; "),"Content-Type":"application/octet-stream","X-Instruction-Filename":encodeURIComponent("instructions.docx")},
  body: teacherDoc.buf,
});
const importJson = await importRes.json();
ok("Word instructions file imports", importRes.status===200 && importJson.summary.tasks===1 && importJson.summary.questions>=6);
const importedDetail = (await api(t,"GET",`/teacher/sessions/${importedSession.id}`)).json;
ok("import restores the custom part name", importedDetail.parts[0].title==="Team Design Lab");
ok("import restores the task block", importedDetail.parts[0].instructionBlocks.length===1 && importedDetail.parts[0].instructionBlocks[0].title==="Plan");
ok("import restores question formats and keys", importedDetail.parts[0].questions[0].type==="mc" && importedDetail.parts[0].questions[0].correct?.[0]===0 && importedDetail.parts[0].questions[1].type==="tf");
ok("import restores the criterion tag", importedDetail.parts[0].questions[0].criterion==="Criterion B1");
ok("import restores the extended response", importedDetail.parts[0].questions[4].type==="long");
ok("import restores the photo-only question", importedDetail.parts[0].questions[5].type==="photo");
ok("import keeps the photo opt-in", importedDetail.parts[0].questions[3].allowPhoto===true);

// Hint chatbot
const pdf = HINT_PDF;
const up = await fetch(`${BASE}/api/teacher/sessions/${sid}/parts/1/chat`,{method:"PUT",headers:{Cookie:Object.entries(t.cookies).map(([k,v])=>`${k}=${v}`).join("; "),"Content-Type":"application/octet-stream","X-Instruction-Filename":encodeURIComponent("answer-key.pdf")},body:pdf});
const upj = await up.json();
ok("hint PDF uploads and turns on", up.status===200 && upj.chat.enabled===true);
ok("student sees the hint helper flag", (await api(s,"GET","/student/state")).json.parts[0].hintChat===true);
const hint = await api(s,"POST","/student/parts/1/hint",{message:"What is the independent variable and what should stay the same?"});
ok("hint helper replies", hint.status===200 && hint.json.reply.length>20);
ok("hint never gives the answer", !/type of paper towel|mass of water absorbed|absorbs the most/i.test(hint.json.reply), hint.json.reply);
const rename = await api(t,"PATCH",`/teacher/sessions/${sid}/parts/1/chat`,{name:"Lab Buddy"});
ok("teacher can name the general bot", rename.status===200 && rename.json.chat.botName==="Lab Buddy");
ok("student sees the bot name", (await api(s,"GET","/student/state")).json.parts[0].hintChatName==="Lab Buddy");

// Per-question hint bot
const qChat = await fetch(`${BASE}/api/teacher/sessions/${sid}/parts/1/questions/${encodeURIComponent(qkeys[0])}/chat`,{method:"PUT",headers:{Cookie:Object.entries(t.cookies).map(([k,v])=>`${k}=${v}`).join("; "),"Content-Type":"application/octet-stream","X-Instruction-Filename":encodeURIComponent("q1-key.pdf")},body:pdf});
const qChatJson = await qChat.json();
ok("hint PDF can attach to one question", qChat.status===200 && qChatJson.chat.enabled===true);
ok("student state lists the question bot", (await api(s,"GET","/student/state")).json.parts[0].questionHintKeys.includes(qkeys[0]));
const qHint = await api(s,"POST",`/student/parts/1/questions/${encodeURIComponent(qkeys[0])}/hint`,{message:"Why is water volume the control?"});
ok("question hint replies with a nudge", qHint.status===200 && qHint.json.reply.length>20 && !/volume of water must stay/i.test(qHint.json.reply));

// Student-started timer + teacher unlock
const timer = await api(t,"PUT",`/teacher/sessions/${sid}/parts/1/timer`,{minutes:10,enforce:true,mode:"student"});
ok("student-started timer is set", timer.status===200 && timer.json.timer.mode==="student");
const beforeStart = (await api(s,"GET","/student/state")).json.parts[0];
ok("before starting, the student sees the timer but not the questions", beforeStart.awaitingStart===true && !beforeStart.questions && !beforeStart.instructionBlocks);
const start = await api(s,"POST","/student/timer/start",{part:1});
ok("student starts their timer", start.status===200 && !start.json.timer.notStarted);
const afterStart = (await api(s,"GET","/student/state")).json.parts[0];
ok("after starting, the questions appear", !afterStart.awaitingStart && Array.isArray(afterStart.questions) && afterStart.questions.length===6);
const status = (await api(t,"GET",`/teacher/sessions/${sid}/status`)).json;
const member = status.groups.flatMap(g=>g.members).find(m=>m.name==="Ann");
ok("teacher sees the student's timer", !!member && !!member.timers?.find((x) => x.part === 1)?.startedAt);
// Move this student's start time into the past to simulate the timer running out.
const dbPath = `${process.env.DATA_DIR || "./data"}/app.db`;
const db = new DatabaseSync(dbPath);
db.exec(`UPDATE student_timers SET started_at = started_at - 20*60*1000 WHERE session_id=${sid} AND part=1`);
db.close();
const editBlocked = await api(s,"POST","/student/entries",{part:1,tag:"Accuracy",body:"Too late to edit"});
ok("time-up blocks editing", editBlocked.status===403 && editBlocked.json.error==="time_up");
const unlock = await api(t,"PUT",`/teacher/sessions/${sid}/students/${member.id}/parts/1/timer-unlock`,{unlocked:true});
ok("teacher unlocks the student", unlock.status===200 && unlock.json.timer.unlocked===true);
const editAllowed = await api(s,"POST","/student/entries",{part:1,tag:"Accuracy",body:"Teacher reopened editing"});
ok("reopened timer allows editing again", editAllowed.status===200);
const relock = await api(t,"PUT",`/teacher/sessions/${sid}/students/${member.id}/parts/1/timer-unlock`,{unlocked:false});
ok("teacher can lock again", relock.status===200 && relock.json.timer.unlocked===false);
const blockedAfterZero = await api(s,"POST","/student/submit-individual",{part:1,confirm:true});
ok("by default submissions close at zero (test conditions)", blockedAfterZero.status===403 && blockedAfterZero.json.error==="time_up");
const allowAfter = await api(t,"PUT",`/teacher/sessions/${sid}/parts/1/timer/enforce`,{enforce:true,allowSubmitAfter:true});
ok("teacher can allow submitting after zero", allowAfter.status===200 && allowAfter.json.timer.allowSubmitAfter===true);
const submitAfterTimeUp = await api(s,"POST","/student/submit-individual",{part:1,confirm:true});
ok("student can submit after zero when the teacher allows it", submitAfterTimeUp.status===200 && submitAfterTimeUp.json.individualSubmission.status==="submitted");

// Entries can be switched off so a part only collects guiding-question answers.
const offEntries = await api(t,"PATCH",`/teacher/sessions/${sid}/parts/1/settings`,{entriesEnabled:false});
ok("teacher can turn entries off", offEntries.status===200 && offEntries.json.parts[0].entriesEnabled===false);
ok("student sees entries are off", (await api(s,"GET","/student/state")).json.parts[0].entriesEnabled===false);
const blockedEntry = await api(s,"POST","/student/entries",{part:1,tag:"Accuracy",body:"Should not save"});
ok("entry writing is refused when entries are off", blockedEntry.status===403 && blockedEntry.json.error==="entries_disabled");
const blockedGroupSubmit = await api(s,"POST","/student/submit",{part:1,confirm:true});
ok("group submission is refused when entries are off", blockedGroupSubmit.status===403);
const onEntries = await api(t,"PATCH",`/teacher/sessions/${sid}/parts/1/settings`,{entriesEnabled:true});
ok("teacher can turn entries back on", onEntries.status===200 && onEntries.json.parts[0].entriesEnabled===true);

// Stage settings can be switched off for a part; hints and critique prompts then disappear for students.
const offStage = await api(t,"PATCH",`/teacher/sessions/${sid}/parts/1/settings`,{stageSettingsEnabled:false});
ok("teacher can turn stage settings off", offStage.status===200 && offStage.json.parts[0].stageSettingsEnabled===false);
const stageState = (await api(s,"GET","/student/state")).json;
ok("stage settings off hides design tag hints", !stageState.parts[0].designTagHints);
const boardOff = (await api(s,"GET","/student/class")).json;
ok("stage settings off removes critique prompts for that part", (boardOff.promptsByPart?.[1] ?? []).length === 0);
const onStage = await api(t,"PATCH",`/teacher/sessions/${sid}/parts/1/settings`,{stageSettingsEnabled:true});
ok("teacher can turn stage settings back on", onStage.status===200 && onStage.json.parts[0].stageSettingsEnabled===true);

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(fails); process.exit(1); }
