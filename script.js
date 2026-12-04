// ---------------------------------------------------------------------
// Course class
// ---------------------------------------------------------------------

const MISSING_TEXT = 'N/A';
const SEASON_ORDER = { Winter: 0, Spring: 1, Summer: 2, Fall: 3 };
const SEMESTER_PATTERN = /^(Winter|Spring|Summer|Fall) (\d{4})$/;

class Course {
    constructor(raw) {
        this.id = Course.cleanText(raw.id);
        this.title = Course.cleanText(raw.title);
        this.department = Course.cleanText(raw.department);
        this.instructor = Course.cleanText(raw.instructor);
        this.description = Course.cleanText(raw.description);
        this.semester = Course.cleanText(raw.semester);
        this.level = Course.cleanNumber(raw.level);
        this.credits = Course.cleanNumber(raw.credits);
    }

    // A record is usable only if it is an object with an id or a title.
    static isUsableRecord(raw) {
        return raw !== null
            && typeof raw === 'object'
            && !Array.isArray(raw)
            && (Course.cleanText(raw.id) !== '' || Course.cleanText(raw.title) !== '');
    }

    // Returns a trimmed string, or '' when the value is missing or not text/number.
    static cleanText(value) {
        if (typeof value === 'string') return value.trim();
        if (typeof value === 'number' && Number.isFinite(value)) return String(value);
        return '';
    }

    // Returns a finite number, or null when the value is missing or not numeric.
    static cleanNumber(value) {
        if (typeof value === 'string' && value.trim() !== '') value = Number(value);
        return typeof value === 'number' && Number.isFinite(value) ? value : null;
    }

    get displayId() {
        return this.id || MISSING_TEXT;
    }

    get displayTitle() {
        return this.title || MISSING_TEXT;
    }

    get listLabel() {
        return this.id || this.title;
    }

    // Sortable number for the semester ("Fall 2025"), or null if missing/invalid.
    get semesterRank() {
        const match = SEMESTER_PATTERN.exec(this.semester);
        if (match === null) return null;
        return Number(match[2]) * 10 + SEASON_ORDER[match[1]];
    }

    // The label/value pairs shown in the detail panel.
    get detailFields() {
        return [
            ['Title', this.displayTitle],
            ['Department', this.department || MISSING_TEXT],
            ['Level', this.level === null ? MISSING_TEXT : this.level],
            ['Credits', this.credits === null ? MISSING_TEXT : this.credits],
            ['Instructor', this.instructor || MISSING_TEXT],
            ['Semester', this.semester || MISSING_TEXT],
        ];
    }
}

// ---------------------------------------------------------------------
// Page state and elements
// ---------------------------------------------------------------------

const fileInput = document.getElementById('file-input');
const messageBox = document.getElementById('message');
const courseList = document.getElementById('course-list');
const detailsPanel = document.getElementById('course-details');
const sortSelect = document.getElementById('sort-select');

// Each filter: its dropdown, the Course property it reads, and how to order its options.
const filterConfigs = [
    { select: document.getElementById('filter-department'), property: 'department', numeric: false },
    { select: document.getElementById('filter-level'), property: 'level', numeric: true },
    { select: document.getElementById('filter-credits'), property: 'credits', numeric: true },
    { select: document.getElementById('filter-instructor'), property: 'instructor', numeric: false },
];

let allCourses = [];
let selectedCourse = null;

// ---------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------

function showMessage(text, kind) {
    messageBox.textContent = text;
    messageBox.className = kind;
}

function clearMessage() {
    showMessage('', '');
}

// ---------------------------------------------------------------------
// Loading data
// ---------------------------------------------------------------------

// Turns the parsed JSON into Course objects. Throws a readable Error if the shape is wrong.
function buildCourses(parsedData) {
    if (!Array.isArray(parsedData)) {
        throw new Error('Invalid JSON file format: expected a list of courses.');
    }
    const courses = parsedData.filter(Course.isUsableRecord).map((raw) => new Course(raw));
    if (courses.length === 0) {
        throw new Error('No valid courses found in the file.');
    }
    const skippedCount = parsedData.length - courses.length;
    return { courses, skippedCount };
}

function handleFileText(fileText) {
    if (fileText.trim() === '') {
        throw new Error('The file is empty.');
    }
    let parsedData;
    try {
        parsedData = JSON.parse(fileText);
    } catch (parseError) {
        throw new Error('Invalid JSON file format.');
    }
    return buildCourses(parsedData);
}

function resetPage() {
    allCourses = [];
    selectedCourse = null;
    sortSelect.value = 'none';
    populateFilters();
    renderCourseList([]);
    showDetailsPlaceholder();
}

function loadSelectedFile() {
    const file = fileInput.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
        try {
            const { courses, skippedCount } = handleFileText(String(reader.result));
            allCourses = courses;
            selectedCourse = null;
            sortSelect.value = 'none';
            populateFilters();
            showDetailsPlaceholder();
            updateCourseList();
            if (skippedCount > 0) {
                showMessage(`Loaded ${courses.length} courses. Skipped ${skippedCount} invalid entries.`, 'warning');
            } else {
                clearMessage();
            }
        } catch (loadError) {
            resetPage();
            showMessage(loadError.message, 'error');
        }
    };
    reader.onerror = () => {
        resetPage();
        showMessage('The file could not be read.', 'error');
    };
    reader.readAsText(file);
}

// ---------------------------------------------------------------------
// Filtering
// ---------------------------------------------------------------------

// Unique, non-empty values of one Course property, in a sensible order.
function uniqueValues(courses, config) {
    const values = courses
        .map((course) => course[config.property])
        .filter((value) => value !== null && value !== '');
    const unique = [...new Set(values)];
    return config.numeric
        ? unique.sort((a, b) => a - b)
        : unique.sort((a, b) => a.localeCompare(b));
}

function populateFilters() {
    for (const config of filterConfigs) {
        config.select.length = 1;
        for (const value of uniqueValues(allCourses, config)) {
            config.select.add(new Option(String(value), String(value)));
        }
        config.select.value = '';
    }
}

// Keeps only the courses that match every filter that is not set to "All".
function applyFilters(courses) {
    return courses.filter((course) =>
        filterConfigs.every((config) =>
            config.select.value === '' || String(course[config.property]) === config.select.value
        )
    );
}

// ---------------------------------------------------------------------
// Sorting
// ---------------------------------------------------------------------

function compareText(a, b) {
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

// Missing/invalid semesters always go to the end, whichever direction is chosen.
function compareSemesters(a, b, direction) {
    const rankA = a.semesterRank;
    const rankB = b.semesterRank;
    if (rankA === null && rankB === null) return 0;
    if (rankA === null) return 1;
    if (rankB === null) return -1;
    return (rankA - rankB) * direction;
}

function applySort(courses) {
    const [field, order] = sortSelect.value.split('-');
    const direction = order === 'desc' ? -1 : 1;
    const sorted = [...courses];

    if (field === 'id') {
        sorted.sort((a, b) => compareText(a.id, b.id) * direction);
    } else if (field === 'title') {
        sorted.sort((a, b) => compareText(a.title, b.title) * direction);
    } else if (field === 'semester') {
        sorted.sort((a, b) => compareSemesters(a, b, direction));
    }
    return sorted;
}

// ---------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------

function renderCourseList(courses) {
    courseList.replaceChildren();

    if (courses.length === 0) {
        const emptyItem = document.createElement('li');
        emptyItem.className = 'empty';
        emptyItem.textContent = allCourses.length === 0
            ? 'No courses loaded.'
            : 'No courses match the selected filters.';
        courseList.append(emptyItem);
        return;
    }

    for (const course of courses) {
        const item = document.createElement('li');
        item.textContent = course.listLabel;
        item.tabIndex = 0;
        if (course === selectedCourse) item.classList.add('selected');
        item.addEventListener('click', () => selectCourse(course));
        item.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                selectCourse(course);
            }
        });
        courseList.append(item);
    }
}

function updateCourseList() {
    renderCourseList(applySort(applyFilters(allCourses)));
}

function showDetailsPlaceholder() {
    const placeholder = document.createElement('p');
    placeholder.className = 'placeholder';
    placeholder.textContent = 'Select a course to see its details.';
    detailsPanel.replaceChildren(placeholder);
}

function selectCourse(course) {
    selectedCourse = course;

    const heading = document.createElement('h3');
    heading.textContent = course.displayId;
    detailsPanel.replaceChildren(heading);

    for (const [label, value] of course.detailFields) {
        const line = document.createElement('p');
        const labelElement = document.createElement('strong');
        labelElement.textContent = `${label}: `;
        line.append(labelElement, String(value));
        detailsPanel.append(line);
    }

    const description = document.createElement('p');
    description.textContent = course.description || 'No description available.';
    detailsPanel.append(description);

    updateCourseList();
}

// ---------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------

fileInput.addEventListener('change', loadSelectedFile);
sortSelect.addEventListener('change', updateCourseList);
for (const config of filterConfigs) {
    config.select.addEventListener('change', updateCourseList);
}

renderCourseList([]);
