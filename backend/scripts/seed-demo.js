const dotenv = require("dotenv");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const connectDB = require("../config/db");
const {
    User,
    Department,
    Grievance,
    StatusHistory,
    Notification,
    Announcement,
    AuditLog,
    Officer,
    OfficerAssignment,
    Escalation,
    Counter,
    ContactMessage,
} = require("../models");

dotenv.config();

const daysAgo = (days, hours = 10) => {
    const d = new Date();
    d.setDate(d.getDate() - days);
    d.setHours(hours, (days * 7) % 60, 0, 0);
    return d;
};

const daysFromNow = (days) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d;
};

async function seedDemo() {
    await connectDB();
    console.log("Connected. Seeding large presentation dataset (additive/idempotent)...");

    const [adminHash, managerHash, citizenHash] = await Promise.all([
        bcrypt.hash("DemoAdmin@2026!", 10),
        bcrypt.hash("DemoManager@2026!", 10),
        bcrypt.hash("DemoCitizen@2026!", 10),
    ]);

    // 1. Departments (8)
    const deptSpecs = [
        { name: "Water Supply", code: "WATER", description: "Municipal drinking water supply, pipelines, and quality.", contactEmail: "water.dept@cms.local", contactNumber: "+91 79 2550 1101" },
        { name: "Public Works", code: "PWD", description: "Roads, bridges, drainage, and civic infrastructure.", contactEmail: "pwd.dept@cms.local", contactNumber: "+91 79 2550 1102" },
        { name: "Electricity", code: "ELECTRICITY", description: "Streetlights, power distribution, and transformer maintenance.", contactEmail: "elec.dept@cms.local", contactNumber: "+91 79 2550 1103" },
        { name: "Sanitation and Waste Management", code: "SANITATION", description: "Door-to-door collection, sweeping, and waste disposal.", contactEmail: "sanitation.dept@cms.local", contactNumber: "+91 79 2550 1104" },
        { name: "Transportation", code: "TRANSPORT", description: "City bus services, stops, and traffic management.", contactEmail: "transport.dept@cms.local", contactNumber: "+91 79 2550 1105" },
        { name: "Public Health", code: "HEALTH", description: "Primary health centres, clinics, and vector control.", contactEmail: "health.dept@cms.local", contactNumber: "+91 79 2550 1106" },
        { name: "Education", code: "EDU", description: "Municipal schools, facilities, and scholarships.", contactEmail: "edu.dept@cms.local", contactNumber: "+91 79 2550 1107" },
        { name: "Municipal Services", code: "MUNICIPAL", description: "Certificates, property tax, and civic parks.", contactEmail: "municipal.dept@cms.local", contactNumber: "+91 79 2550 1108" },
    ];
    const deptMap = {};
    for (const spec of deptSpecs) {
        const doc = await Department.findOneAndUpdate(
            { name: spec.name },
            { $set: { ...spec, isActive: true } },
            { returnDocument: "after", upsert: true, runValidators: true }
        );
        deptMap[spec.code] = doc;
    }

    // 2. Users: Admin + 6 Managers + 15 Citizens
    let admin = await User.findOne({ role: "admin" });
    if (!admin) {
        admin = await User.create({
            name: "System Administrator",
            email: "admin.demo@cms.local",
            role: "admin",
            password: adminHash,
            isActive: true,
        });
    }

    const managerSpecs = [
        { name: "Rajesh Patel", email: "manager.water@cms.local", dept: "WATER", contactNumber: "+91 98250 11001" },
        { name: "Sunita Deshmukh", email: "manager.pwd@cms.local", dept: "PWD", contactNumber: "+91 98250 11002" },
        { name: "Vikram Joshi", email: "manager.elec@cms.local", dept: "ELECTRICITY", contactNumber: "+91 98250 11003" },
        { name: "Kavita Nair", email: "manager.sanitation@cms.local", dept: "SANITATION", contactNumber: "+91 98250 11004" },
        { name: "Arvind Kulkarni", email: "manager.transport@cms.local", dept: "TRANSPORT", contactNumber: "+91 98250 11005" },
        { name: "Dr. Meenakshi Rao", email: "manager.health@cms.local", dept: "HEALTH", contactNumber: "+91 98250 11006" },
    ];
    const managerMap = {};
    for (const m of managerSpecs) {
        let user = await User.findOne({ email: m.email });
        if (!user) {
            user = await User.create({
                name: m.name,
                email: m.email,
                role: "manager",
                departmentId: deptMap[m.dept]._id,
                contactNumber: m.contactNumber,
                password: managerHash,
                isActive: true,
            });
        }
        managerMap[m.dept] = user;
    }

    const citizenSpecs = [
        { name: "Aarav Sharma", email: "citizen.aarav@cms.local", contactNumber: "+91 98765 43210", gender: "male", state: "Gujarat", district: "Ahmedabad", city: "Ahmedabad City", ward: "Ward 12", line: "42 Shastri Nagar", landmark: "Near Water Tank", pin: "380013" },
        { name: "Priya Verma", email: "citizen.priya@cms.local", contactNumber: "+91 98765 43211", gender: "female", state: "Gujarat", district: "Surat", city: "Surat City", ward: "Ward 4", line: "18 Athwa Lines", landmark: "Opp. City Park", pin: "395001" },
        { name: "Rohan Kulkarni", email: "citizen.rohan@cms.local", contactNumber: "+91 98765 43212", gender: "male", state: "Maharashtra", district: "Pune", city: "Pune City", ward: "Kothrud", line: "702 Paud Road", landmark: "Near Metro Station", pin: "411038" },
        { name: "Meera Iyer", email: "citizen.meera@cms.local", contactNumber: "+91 98765 43213", gender: "female", state: "Gujarat", district: "Vadodara", city: "Vadodara City", ward: "Alkapuri", line: "9 R.C. Dutt Road", landmark: "Behind Express Hotel", pin: "390007" },
        { name: "Siddharth Nair", email: "citizen.siddharth@cms.local", contactNumber: "+91 98765 43214", gender: "male", state: "Gujarat", district: "Rajkot", city: "Rajkot City", ward: "Ward 7", line: "105 Kalawad Road", landmark: "Near Crystal Mall", pin: "360005" },
        { name: "Ananya Chatterjee", email: "citizen.ananya@cms.local", contactNumber: "+91 98765 43215", gender: "female", state: "Maharashtra", district: "Mumbai", city: "Andheri West", ward: "Ward K-West", line: "24 Lokhandwala Complex", landmark: "Near Market", pin: "400053" },
        { name: "Kunal Bansal", email: "citizen.kunal@cms.local", contactNumber: "+91 98765 43216", gender: "male", state: "Delhi", district: "South Delhi", city: "Saket", ward: "Ward 15", line: "B-19 Saket", landmark: "Near PVR", pin: "110017" },
        { name: "Nandini Reddy", email: "citizen.nandini@cms.local", contactNumber: "+91 98765 43217", gender: "female", state: "Telangana", district: "Hyderabad", city: "Madhapur", ward: "Ward 104", line: "88 Hitech City Road", landmark: "Near Cyber Towers", pin: "500081" },
        { name: "Harshvardhan Jadeja", email: "citizen.harsh@cms.local", contactNumber: "+91 98765 43218", gender: "male", state: "Gujarat", district: "Ahmedabad", city: "Ahmedabad City", ward: "Navrangpura", line: "14 C.G. Road", landmark: "Near Municipal Market", pin: "380009" },
        { name: "Pooja Tiwari", email: "citizen.pooja@cms.local", contactNumber: "+91 98765 43219", gender: "female", state: "Uttar Pradesh", district: "Lucknow", city: "Gomti Nagar", ward: "Ward 22", line: "312 Vibhuti Khand", landmark: "Near High Court", pin: "226010" },
        { name: "Devansh Modi", email: "citizen.devansh@cms.local", contactNumber: "+91 98765 43220", gender: "male", state: "Gujarat", district: "Gandhinagar", city: "Gandhinagar", ward: "Sector 21", line: "Plot 56 Sector 21", landmark: "Near Shopping Centre", pin: "382021" },
        { name: "Shreya Sengupta", email: "citizen.shreya@cms.local", contactNumber: "+91 98765 43221", gender: "female", state: "Karnataka", district: "Bengaluru", city: "Indiranagar", ward: "Ward 80", line: "100 Feet Road", landmark: "Near Metro", pin: "560038" },
        { name: "Manish Rawat", email: "citizen.manish@cms.local", contactNumber: "+91 98765 43222", gender: "male", state: "Rajasthan", district: "Jaipur", city: "Malviya Nagar", ward: "Ward 31", line: "67 Sector 5", landmark: "Near WTP", pin: "302017" },
        { name: "Ishita Bose", email: "citizen.ishita@cms.local", contactNumber: "+91 98765 43223", gender: "female", state: "West Bengal", district: "Kolkata", city: "Salt Lake", ward: "Ward 19", line: "BD-45 Sector 1", landmark: "Near Tank 4", pin: "700064" },
        { name: "Varun Malhotra", email: "citizen.varun@cms.local", contactNumber: "+91 98765 43224", gender: "male", state: "Gujarat", district: "Surat", city: "Surat City", ward: "Adajan", line: "51 Honey Park Road", landmark: "Near Canal Walkway", pin: "395009" },
    ];
    const citizens = [];
    for (const c of citizenSpecs) {
        let user = await User.findOne({ email: c.email });
        if (!user) {
            user = await User.create({
                name: c.name,
                email: c.email,
                contactNumber: c.contactNumber,
                gender: c.gender,
                dateOfBirth: new Date("1992-06-15"),
                address: {
                    state: c.state,
                    district: c.district,
                    cityOrTaluka: c.city,
                    villageOrWard: c.ward,
                    line: c.line,
                    landmark: c.landmark,
                    pinCode: c.pin,
                },
                role: "citizen",
                password: citizenHash,
                emailVerified: true,
                termsAccepted: true,
                termsAcceptedAt: daysAgo(150),
                isActive: true,
            });
        }
        citizens.push(user);
    }

    // 3. Officers (20) + Counter
    const officerSpecs = [
        { officerId: "OFF-001", name: "Neha Sharma", email: "neha.sharma@cms.local", contactNumber: "+91 98251 20001", dept: "WATER", designation: "Junior Engineer", status: "active" },
        { officerId: "OFF-002", name: "Amit Singh", email: "amit.singh@cms.local", contactNumber: "+91 98251 20002", dept: "WATER", designation: "Field Inspector", status: "active" },
        { officerId: "OFF-003", name: "Deepak Chauhan", email: "deepak.chauhan@cms.local", contactNumber: "+91 98251 20003", dept: "WATER", designation: "Pipeline Supervisor", status: "inactive" },
        { officerId: "OFF-004", name: "Rakesh Kumar", email: "rakesh.kumar@cms.local", contactNumber: "+91 98251 20004", dept: "PWD", designation: "Assistant Engineer", status: "active" },
        { officerId: "OFF-005", name: "Anjali Mehta", email: "anjali.mehta@cms.local", contactNumber: "+91 98251 20005", dept: "PWD", designation: "Road Inspector", status: "active" },
        { officerId: "OFF-006", name: "Pooja Verma", email: "pooja.verma@cms.local", contactNumber: "+91 98251 20006", dept: "ELECTRICITY", designation: "Electrical Supervisor", status: "active" },
        { officerId: "OFF-007", name: "Suresh Nair", email: "suresh.nair@cms.local", contactNumber: "+91 98251 20007", dept: "ELECTRICITY", designation: "Line Technician", status: "active" },
        { officerId: "OFF-008", name: "Farhan Shaikh", email: "farhan.shaikh@cms.local", contactNumber: "+91 98251 20008", dept: "SANITATION", designation: "Sanitation Inspector", status: "active" },
        { officerId: "OFF-009", name: "Ritika Deshpande", email: "ritika.deshpande@cms.local", contactNumber: "+91 98251 20009", dept: "WATER", designation: "Water Quality Analyst", status: "active" },
        { officerId: "OFF-010", name: "Gaurav Bhatt", email: "gaurav.bhatt@cms.local", contactNumber: "+91 98251 20010", dept: "WATER", designation: "Senior Valve Technician", status: "active" },
        { officerId: "OFF-011", name: "Prakash Solanki", email: "prakash.solanki@cms.local", contactNumber: "+91 98251 20011", dept: "PWD", designation: "Drainage Engineer", status: "active" },
        { officerId: "OFF-012", name: "Nisha Rathore", email: "nisha.rathore@cms.local", contactNumber: "+91 98251 20012", dept: "PWD", designation: "Civil Supervisor", status: "inactive" },
        { officerId: "OFF-013", name: "Tarun Gill", email: "tarun.gill@cms.local", contactNumber: "+91 98251 20013", dept: "ELECTRICITY", designation: "Substation Officer", status: "active" },
        { officerId: "OFF-014", name: "Bhavna Parmar", email: "bhavna.parmar@cms.local", contactNumber: "+91 98251 20014", dept: "SANITATION", designation: "Zone Sanitary Officer", status: "active" },
        { officerId: "OFF-015", name: "Imran Qureshi", email: "imran.qureshi@cms.local", contactNumber: "+91 98251 20015", dept: "SANITATION", designation: "Waste Fleet Supervisor", status: "active" },
        { officerId: "OFF-016", name: "Kiran Gokhale", email: "kiran.gokhale@cms.local", contactNumber: "+91 98251 20016", dept: "TRANSPORT", designation: "Depot Operations Officer", status: "active" },
        { officerId: "OFF-017", name: "Snehal Joshi", email: "snehal.joshi@cms.local", contactNumber: "+91 98251 20017", dept: "TRANSPORT", designation: "Route Inspector", status: "active" },
        { officerId: "OFF-018", name: "Dr. Alok Sinha", email: "alok.sinha@cms.local", contactNumber: "+91 98251 20018", dept: "HEALTH", designation: "Medical Officer", status: "active" },
        { officerId: "OFF-019", name: "Rashmi Hegde", email: "rashmi.hegde@cms.local", contactNumber: "+91 98251 20019", dept: "HEALTH", designation: "Vector Control Inspector", status: "active" },
        { officerId: "OFF-020", name: "Yogesh Yadav", email: "yogesh.yadav@cms.local", contactNumber: "+91 98251 20020", dept: "WATER", designation: "Assistant Pipeline Engineer", status: "active" },
    ];
    const officerMap = {};
    for (const o of officerSpecs) {
        const doc = await Officer.findOneAndUpdate(
            { officerId: o.officerId },
            {
                $setOnInsert: {
                    officerId: o.officerId,
                    name: o.name,
                    email: o.email,
                    contactNumber: o.contactNumber,
                    departmentId: deptMap[o.dept]._id,
                    designation: o.designation,
                    status: o.status,
                },
            },
            { returnDocument: "after", upsert: true, runValidators: true }
        );
        officerMap[o.officerId] = doc;
    }
    const currentCounter = await Counter.findById("officer");
    if (!currentCounter || currentCounter.seq < 20) {
        await Counter.findByIdAndUpdate("officer", { $set: { seq: 20 } }, { upsert: true });
    }

    // 4. Grievances (90 across 6 months, all statuses, priorities, and departments)
    const templates = [
        { dept: "WATER", category: "Water Supply", sub: "No Water Supply", nature: "Non-Availability of Government Service", officers: ["OFF-001", "OFF-002", "OFF-009", "OFF-010", "OFF-020"], titles: [
            "No drinking water supply for 4 consecutive days",
            "Main pipeline leakage flooding residential lane",
            "Low water pressure during morning supply hours",
            "Contaminated muddy water coming from municipal tap",
            "Broken underground water valve cover on main road",
            "Irregular water supply schedule in residential block",
            "Water meter replacement pending after application",
            "Burst distribution pipe wasting potable water",
        ]},
        { dept: "PWD", category: "Roads and Infrastructure", sub: "Potholes", nature: "Infrastructure Problem", officers: ["OFF-004", "OFF-005", "OFF-011"], titles: [
            "Deep potholes on arterial road causing traffic hazard",
            "Stormwater drain cover missing near school gate",
            "Broken footpath tiles along commercial street",
            "Waterlogging due to blocked roadside culvert",
            "Incomplete road resurfacing left with loose gravel",
            "Damaged speed breaker without reflective paint",
        ]},
        { dept: "ELECTRICITY", category: "Electricity", sub: "Streetlight Not Working", nature: "Public Safety Concern", officers: ["OFF-006", "OFF-007", "OFF-013"], titles: [
            "Streetlights not working on Station Main Road",
            "Frequent voltage fluctuations damaging home appliances",
            "Leaning electricity pole near community park",
            "Sparking distribution box on residential corner",
            "Unscheduled evening power outages in Ward 7",
        ]},
        { dept: "SANITATION", category: "Sanitation and Waste Management", sub: "Garbage Collection Issues", nature: "Poor Quality of Service", officers: ["OFF-008", "OFF-014", "OFF-015"], titles: [
            "Irregular door-to-door garbage collection in lane 4",
            "Overflowing community dustbin near market chowk",
            "Open sewer drain emitting foul odour near clinic",
            "Accumulated construction debris blocking alleyway",
            "Public toilet maintenance required at bus stand",
        ]},
        { dept: "TRANSPORT", category: "Transportation", sub: "Public Bus Services", nature: "Delay in Government Service", officers: ["OFF-016", "OFF-017"], titles: [
            "Frequent cancellation of morning bus on Route 14",
            "Damaged bus shelter roof at Central Chowk",
            "Traffic signal timing malfunction at Ring Road",
        ]},
        { dept: "HEALTH", category: "Public Health", sub: "Disease Prevention Services", nature: "Public Safety Concern", officers: ["OFF-018", "OFF-019"], titles: [
            "Mosquito fogging requested in stagnant water zone",
            "Medicine stock-out at Ward Primary Health Centre",
            "Unhygienic stagnant pool near vegetable market",
        ]},
    ];

    const statusCycle = [
        "resolved", "closed", "resolved", "in_progress", "assigned",
        "resolved", "in_progress", "assigned", "under_review", "closed",
        "resolved", "assigned", "in_progress", "submitted", "rejected",
    ];
    const priorityCycle = ["medium", "high", "urgent", "low", "medium", "high", "medium", "urgent", "low", "high"];

    const grievanceSpecs = [];
    for (let i = 1; i <= 90; i += 1) {
        const ref = `GRV-202612-DEMO${String(i).padStart(2, "0")}`;
        // Weight Water Supply & PWD slightly higher so manager demos look super rich
        const tmpl = i <= 32 ? templates[0] : i <= 54 ? templates[1] : templates[2 + ((i - 55) % 4)];
        const titleBase = tmpl.titles[(i - 1) % tmpl.titles.length];
        const citizenIdx = (i - 1) % citizens.length;
        const citizen = citizens[citizenIdx];
        const status = statusCycle[(i - 1) % statusCycle.length];
        const priority = priorityCycle[(i - 1) % priorityCycle.length];

        // Spread across 1 to 170 days ago (6 months!)
        const createdDaysAgo = Math.max(1, ((i * 11) % 170) + 1);
        const isTerminalSuccess = status === "resolved" || status === "closed";
        const resolutionLag = 2 + (i % 8);
        const resolvedDaysAgo = isTerminalSuccess ? Math.max(1, createdDaysAgo - Math.min(createdDaysAgo - 1, resolutionLag)) : undefined;

        const isUnassignedToDept = status === "submitted" || status === "rejected";
        const deptCode = isUnassignedToDept ? null : tmpl.dept;
        const reqDeptCode = tmpl.dept;
        const officerId =
            deptCode && ["assigned", "in_progress", "resolved", "closed"].includes(status)
                ? tmpl.officers[(i - 1) % tmpl.officers.length]
                : null;
        const escalate = Boolean(deptCode && ["assigned", "in_progress"].includes(status) && priority === "urgent" && i % 3 === 1);

        grievanceSpecs.push({
            ref,
            citizenIdx,
            dept: deptCode,
            reqDept: reqDeptCode,
            title: `${titleBase} (${citizen.address.villageOrWard})`,
            category: tmpl.category,
            sub: tmpl.sub,
            nature: tmpl.nature,
            status,
            priority,
            createdDaysAgo,
            resolvedDaysAgo,
            officerId,
            escalate,
            reassignDemo: i === 1 || i === 4 || i === 33,
            altOfficerId: tmpl.officers[(i) % tmpl.officers.length],
        });
    }

    let createdCount = 0;
    for (const g of grievanceSpecs) {
        const existing = await Grievance.findOne({ referenceNumber: g.ref }).select("_id");
        if (existing) continue;

        const citizen = citizens[g.citizenIdx];
        const createdAt = daysAgo(g.createdDaysAgo, 9 + (g.citizenIdx % 8));
        const resolvedAt = g.resolvedDaysAgo ? daysAgo(g.resolvedDaysAgo, 16) : undefined;
        const deptObj = g.dept ? deptMap[g.dept] : null;
        const reqDeptObj = g.reqDept ? deptMap[g.reqDept] : deptObj;

        const grievance = await Grievance.create({
            referenceNumber: g.ref,
            title: g.title,
            description: `${g.title}. Residents in ${citizen.address.villageOrWard}, ${citizen.address.cityOrTaluka} have requested timely inspection and corrective action from the concerned municipal department.`,
            category: g.category,
            categoryDetails: {
                subcategory: g.sub,
                natureOfGrievance: g.nature,
                incidentDate: daysAgo(g.createdDaysAgo + 1).toISOString().slice(0, 10),
            },
            location: {
                address: citizen.address.line,
                city: citizen.address.cityOrTaluka,
                state: citizen.address.state,
                postalCode: citizen.address.pinCode,
            },
            incidentLocation: {
                district: citizen.address.district,
                cityOrTaluka: citizen.address.cityOrTaluka,
                villageOrWard: citizen.address.villageOrWard,
                landmark: citizen.address.landmark,
                locationType: "Urban Residential",
            },
            submissionDetails: {
                expectedResolution: "Site inspection and resolution within departmental workflow.",
                additionalRemarks: "Submitted via Citizen Portal.",
            },
            citizenSnapshot: {
                name: citizen.name,
                email: citizen.email,
                address: `${citizen.address.line}, ${citizen.address.cityOrTaluka}, ${citizen.address.state}`,
            },
            declarations: { truth: true, review: true, recordedAt: createdAt },
            citizenId: citizen._id,
            requestedDepartmentId: reqDeptObj?._id,
            departmentId: deptObj?._id,
            status: g.status,
            priority: g.priority,
            resolvedAt,
            createdAt,
            updatedAt: resolvedAt || createdAt,
        });
        createdCount += 1;

        const historyDocs = [
            {
                grievanceId: grievance._id,
                oldStatus: "new",
                newStatus: "submitted",
                changedBy: citizen._id,
                action: "created",
                details: "Grievance submitted",
                createdAt,
            },
        ];

        if (deptObj) {
            historyDocs.push({
                grievanceId: grievance._id,
                oldStatus: "submitted",
                newStatus: g.status === "under_review" ? "under_review" : "assigned",
                changedBy: admin._id,
                action: g.status === "under_review" ? "status_changed" : "department_assigned",
                details: g.status === "under_review" ? "Moved to Under Review" : `Assigned to department ${deptObj.name}`,
                createdAt: new Date(createdAt.getTime() + 3600 * 1000),
            });
        }

        const deptManager = g.dept ? managerMap[g.dept] : null;
        if (deptManager && ["in_progress", "resolved", "closed"].includes(g.status)) {
            historyDocs.push({
                grievanceId: grievance._id,
                oldStatus: "assigned",
                newStatus: "in_progress",
                changedBy: deptManager._id,
                action: "status_changed",
                remarks: "Field inspection started by departmental officer.",
                createdAt: new Date(createdAt.getTime() + 4 * 3600 * 1000),
            });
        }

        if (deptManager && ["resolved", "closed"].includes(g.status)) {
            historyDocs.push({
                grievanceId: grievance._id,
                oldStatus: "in_progress",
                newStatus: "resolved",
                changedBy: deptManager._id,
                action: "status_changed",
                remarks: "Work completed and verified on site.",
                createdAt: resolvedAt || new Date(createdAt.getTime() + 48 * 3600 * 1000),
            });
        }

        if (deptManager && g.status === "closed") {
            historyDocs.push({
                grievanceId: grievance._id,
                oldStatus: "resolved",
                newStatus: "closed",
                changedBy: deptManager._id,
                action: "status_changed",
                remarks: "Closed after citizen verification.",
                createdAt: new Date((resolvedAt || createdAt).getTime() + 12 * 3600 * 1000),
            });
        }

        if (g.status === "rejected") {
            historyDocs.push({
                grievanceId: grievance._id,
                oldStatus: "submitted",
                newStatus: "rejected",
                changedBy: admin._id,
                action: "status_changed",
                remarks: "Outside municipal jurisdiction or duplicate request.",
                createdAt: new Date(createdAt.getTime() + 5 * 3600 * 1000),
            });
        }

        await StatusHistory.insertMany(historyDocs);

        if (g.officerId && deptObj && deptManager) {
            const officer = officerMap[g.officerId];
            if (g.reassignDemo && g.altOfficerId !== g.officerId) {
                const prevOfficer = officerMap[g.altOfficerId];
                const first = await OfficerAssignment.create({
                    grievanceId: grievance._id,
                    officerId: prevOfficer._id,
                    departmentId: deptObj._id,
                    assignedBy: deptManager._id,
                    type: "assigned",
                    remarks: "Initial field inspection assignment.",
                    assignedAt: new Date(createdAt.getTime() + 5000 * 1000),
                    isCurrent: false,
                    endedAt: new Date(createdAt.getTime() + 9000 * 1000),
                    endedBy: deptManager._id,
                    endReason: "reassigned",
                });
                await OfficerAssignment.create({
                    grievanceId: grievance._id,
                    officerId: officer._id,
                    departmentId: deptObj._id,
                    assignedBy: deptManager._id,
                    type: "reassigned",
                    remarks: "Reassigned for faster field resolution.",
                    previousAssignmentId: first._id,
                    previousOfficerId: prevOfficer._id,
                    assignedAt: new Date(createdAt.getTime() + 9000 * 1000),
                    isCurrent: true,
                });
            } else {
                await OfficerAssignment.create({
                    grievanceId: grievance._id,
                    officerId: officer._id,
                    departmentId: deptObj._id,
                    assignedBy: deptManager._id,
                    type: "assigned",
                    remarks: "Assigned for field inspection and resolution.",
                    assignedAt: new Date(createdAt.getTime() + 5000 * 1000),
                    isCurrent: true,
                });
            }
        }

        if (g.escalate && deptObj && deptManager) {
            await Escalation.create({
                grievanceId: grievance._id,
                departmentId: deptObj._id,
                escalatedBy: deptManager._id,
                remarks: "High public impact; escalated for priority departmental attention.",
                statusAtEscalation: g.status,
                priorityAtEscalation: g.priority,
                officerAtEscalationId: g.officerId ? officerMap[g.officerId]._id : undefined,
                createdAt: new Date(createdAt.getTime() + 24 * 3600 * 1000),
            });
        }

        await Notification.create({
            userId: citizen._id,
            grievanceId: grievance._id,
            message: `Grievance ${grievance.referenceNumber} status updated to "${grievance.status.replaceAll("_", " ")}".`,
            isRead: ["resolved", "closed"].includes(g.status),
        });
        if (deptManager && ["assigned", "in_progress"].includes(g.status)) {
            await Notification.create({
                userId: deptManager._id,
                grievanceId: grievance._id,
                message: `Grievance ${grievance.referenceNumber} (${grievance.priority}) requires departmental action.`,
                isRead: false,
            });
        }

        const auditDocs = [
            {
                event: "grievance_created",
                outcome: "success",
                userId: citizen._id,
                role: "citizen",
                identifier: citizen.email,
                targetType: "Grievance",
                targetId: String(grievance._id),
                details: `${grievance.referenceNumber}: submitted`,
                createdAt,
            },
        ];
        if (deptObj) {
            auditDocs.push({
                event: "grievance_assigned",
                outcome: "success",
                userId: admin._id,
                role: "admin",
                identifier: admin.email,
                targetType: "Grievance",
                targetId: String(grievance._id),
                details: `${grievance.referenceNumber}: Assigned to ${deptObj.name}`,
                createdAt: new Date(createdAt.getTime() + 3600 * 1000),
            });
        }
        await AuditLog.insertMany(auditDocs);
    }

    // 5. Announcements (10)
    const announcementSpecs = [
        { title: "Scheduled Maintenance: Online Portal Upgrade Window", description: "The Grievance Redressal Portal will undergo routine maintenance this Sunday between 02:00 AM and 04:00 AM IST.", audience: "all_citizens", publishDate: daysAgo(5, 0), expiryDate: daysFromNow(25), status: "published", publishedAt: daysAgo(5, 9) },
        { title: "Water Supply Pipeline Flushing Notice — North Zone", description: "Preventive flushing of main distribution lines in Ward 12 and adjoining sectors is underway this week.", audience: "department", departmentId: deptMap.WATER._id, publishDate: daysAgo(2, 0), expiryDate: daysFromNow(14), status: "published", publishedAt: daysAgo(2, 10) },
        { title: "24x7 Helpline & Citizen Tracking Guide", description: "Citizens can track their submitted grievances in real time using their GRV reference number from the Track Grievance page.", audience: "all_citizens", publishDate: daysAgo(10, 0), expiryDate: daysFromNow(45), status: "published", publishedAt: daysAgo(10, 9) },
        { title: "LED Streetlight Replacement Phase II", description: "Electricity Department is replacing legacy sodium vapour lamps with smart LED fixtures across major city corridors.", audience: "department", departmentId: deptMap.ELECTRICITY._id, publishDate: daysAgo(3, 0), expiryDate: daysFromNow(20), status: "published", publishedAt: daysAgo(3, 11) },
        { title: "Segregated Waste Collection Timings Updated", description: "Morning collection vehicles will operate from 07:00 AM to 11:00 AM across residential wards.", audience: "department", departmentId: deptMap.SANITATION._id, publishDate: daysAgo(1, 0), expiryDate: daysFromNow(30), status: "published", publishedAt: daysAgo(1, 8) },
        { title: "Monsoon Road Safety Inspection Drive", description: "Public Works teams will inspect arterial roads and stormwater drains ahead of the upcoming seasonal schedule.", audience: "department", departmentId: deptMap.PWD._id, publishDate: daysFromNow(5), expiryDate: daysFromNow(30), status: "published", publishedAt: daysAgo(1, 12) },
        { title: "Ward-Level Health & Vector Control Camp", description: "Mobile health teams will visit residential wards for preventive screening and fogging.", audience: "department", departmentId: deptMap.HEALTH._id, publishDate: daysAgo(30, 0), expiryDate: daysAgo(5, 23), status: "published", publishedAt: daysAgo(30, 9) },
        { title: "Draft: Annual Citizen Satisfaction Survey", description: "Draft announcement for upcoming annual citizen feedback survey across all municipal departments.", audience: "all_citizens", publishDate: daysFromNow(10), expiryDate: daysFromNow(40), status: "draft" },
        { title: "Draft: Bus Route Rationalisation Proposal", description: "Draft notice inviting commuter feedback on peak-hour city bus frequency.", audience: "department", departmentId: deptMap.TRANSPORT._id, publishDate: daysFromNow(12), expiryDate: daysFromNow(42), status: "draft" },
        { title: "Public Holiday Civic Office Timings", description: "Emergency civic helplines remain operational 24x7 during public holidays.", audience: "all_citizens", publishDate: daysAgo(7, 0), expiryDate: daysFromNow(18), status: "published", publishedAt: daysAgo(7, 9) },
    ];
    for (const a of announcementSpecs) {
        const exists = await Announcement.findOne({ title: a.title });
        if (!exists) await Announcement.create({ ...a, createdBy: admin._id });
    }

    // 6. Contact Messages (16)
    const contactSpecs = [
        { name: "Nikhil Desai", email: "nikhil.desai@example.com", mobileNumber: "+91 98250 55101", subject: "Unable to locate reference number", message: "I misplaced my grievance reference number from last week. How can I retrieve it from my dashboard?", status: "new" },
        { name: "Sneha Kapoor", email: "sneha.kapoor@example.com", mobileNumber: "+91 98250 55102", subject: "Attachment upload size inquiry", message: "Can I upload a 6 MB PDF document showing site photographs with my grievance?", status: "in_review" },
        { name: "Karan Malhotra", email: "karan.m@example.com", mobileNumber: "+91 98250 55103", subject: "Clarification on Water Supply notice", message: "Does the North Zone flushing notice affect Ward 14 as well?", status: "responded", adminResponse: "Ward 14 is served by a separate feeder line and is unaffected." },
        { name: "Divya Nair", email: "divya.nair@example.com", mobileNumber: "+91 98250 55104", subject: "Portal accessibility feedback", message: "The new mobile navigation drawer works smoothly on Android Chrome.", status: "closed", adminResponse: "Thank you for sharing your feedback." },
        { name: "Mohit Agarwal", email: "mohit.agarwal@example.com", mobileNumber: "+91 98250 55105", subject: "How to update registered address", message: "I recently shifted to a new ward and want to update my profile address.", status: "responded", adminResponse: "Visit Citizen Profile from the account menu to update your address." },
        { name: "Rekha Menon", email: "rekha.menon@example.com", mobileNumber: "+91 98250 55106", subject: "Streetlight repair follow-up", message: "Is there a way to add a new photo to an already submitted grievance?", status: "responded", adminResponse: "Open your grievance from My Grievances and use the Attachments section while the case is open." },
        { name: "Tarun Bhatia", email: "tarun.bhatia@example.com", mobileNumber: "+91 98250 55107", subject: "Bulk waste pickup request", message: "Can residential societies request special garden-waste collection?", status: "new" },
        { name: "Pallavi Kulkarni", email: "pallavi.k@example.com", mobileNumber: "+91 98250 55108", subject: "Email verification link expired", message: "My verification OTP expired before I checked my inbox. How do I request a new one?", status: "closed", adminResponse: "Use the Resend Verification option on the Verify Email or Citizen Login page." },
        { name: "Sandeep Verma", email: "sandeep.v@example.com", mobileNumber: "+91 98250 55109", subject: "Department jurisdiction question", message: "Which department handles storm drain cleaning vs road pothole repairs?", status: "in_review" },
        { name: "Lakshmi Iyer", email: "lakshmi.iyer@example.com", mobileNumber: "+91 98250 55110", subject: "Senior citizen helpline hours", message: "Are phone helpline operators available on weekends?", status: "new" },
        { name: "Vivek Chawla", email: "vivek.c@example.com", mobileNumber: "+91 98250 55111", subject: "Water quality testing camp", message: "Requesting details on the mobile water testing schedule in Ward 12.", status: "in_review" },
        { name: "Farida Begum", email: "farida.b@example.com", mobileNumber: "+91 98250 55112", subject: "Appreciation for quick pothole fix", message: "Thank you to the Public Works team for repairing our lane within 4 days.", status: "closed", adminResponse: "We appreciate your feedback and have shared it with the department." },
        { name: "Nitin Gokhale", email: "nitin.g@example.com", mobileNumber: "+91 98250 55113", subject: "Multiple attachments format", message: "Are WEBP images supported alongside JPG and PNG?", status: "responded", adminResponse: "Yes, JPG, PNG, WEBP, and PDF up to 10 MB (max 5 files) are supported." },
        { name: "Aarti Sinha", email: "aarti.s@example.com", mobileNumber: "+91 98250 55114", subject: "Bus route 14 timetable", message: "Where can citizens check updated bus timings?", status: "new" },
        { name: "Rameshwar Patil", email: "rameshwar.p@example.com", mobileNumber: "+91 98250 55115", subject: "Password reset email delay", message: "Waiting for password reset link.", status: "in_review" },
        { name: "Kavya Krishnan", email: "kavya.k@example.com", mobileNumber: "+91 98250 55116", subject: "School road safety sign request", message: "Requesting speed limit signage near Ward 4 primary school.", status: "new" },
    ];
    for (const cm of contactSpecs) {
        const exists = await ContactMessage.findOne({ email: cm.email, subject: cm.subject });
        if (!exists) await ContactMessage.create(cm);
    }

    console.log(`Large presentation demo seed complete! Newly inserted grievances: ${createdCount}`);
    console.log("Demo Accounts:");
    console.log("  Admin:   ", admin.email);
    console.log("  Managers:", managerSpecs.map((m) => `${m.email} (${m.dept})`).join(", "), "| Password: DemoManager@2026!");
    console.log("  Citizens:", `${citizens.length} citizen accounts (e.g. citizen.aarav@cms.local) | Password: DemoCitizen@2026!`);
    await mongoose.disconnect();
}

seedDemo().catch(async (error) => {
    console.error(`Demo seeding failed: ${error.message}`);
    await mongoose.disconnect();
    process.exitCode = 1;
});
