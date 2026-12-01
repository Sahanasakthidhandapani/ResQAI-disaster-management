# 🌊 ResQAI Chennai
### Agentic AI-Powered Urban Flood Assessment and Emergency Response System

ResQAI Chennai is an AI-powered disaster assessment and emergency response prototype designed to support urban flood monitoring, infrastructure assessment, and emergency response planning in Chennai, Tamil Nadu.

The platform combines AI-based image analysis, geospatial intelligence, and specialized AI agents to help identify potential flood-related hazards, assess their severity, and support faster emergency response decisions.

---

## 🎯 Problem Statement

Urban flooding can disrupt transportation, damage infrastructure, and create serious risks to human life. Emergency teams often face challenges in identifying affected locations, understanding damage severity, and prioritizing response resources.

ResQAI Chennai aims to address these challenges through an integrated AI-powered disaster assessment platform.

## 💡 Proposed Solution

ResQAI Chennai provides a centralized platform that aims to:

- Analyse uploaded disaster-related images.
- Identify visible flood-related hazards.
- Assess potential infrastructure damage.
- Display incident locations on an interactive Chennai map.
- Analyse nearby emergency facilities.
- Prioritize incidents based on available evidence.
- Generate AI-assisted emergency response recommendations.

## ✨ Key Features

- **AI Image Analysis:** Analyse uploaded images to identify visible hazards and flood-related conditions.
- **Damage Assessment:** Categorize observed infrastructure damage.
- **Geospatial Intelligence:** Associate incidents with geographic locations using available coordinates and GIS data.
- **Risk Prioritization:** Assess incident priority using available information.
- **Emergency Response Planning:** Generate AI-assisted response recommendations.
- **Interactive Chennai Map:** Visualize imported geographic datasets and analysed incidents.
- **Dataset Import:** Support structured geographic data such as CSV, GeoJSON and KML, where implemented.
- **Dashboard:** Display incident information and analysis summaries.

## 🤖 Five Specialized AI Agents

| Agent | Responsibility |
|---|---|
| Image Analysis Agent | Identifies visible hazards in uploaded images |
| Damage Assessment Agent | Evaluates visible infrastructure damage |
| Geospatial Intelligence Agent | Analyses locations and nearby facilities |
| Risk Prioritization Agent | Determines incident priority |
| Emergency Response Planning Agent | Suggests response strategies and resources |

## 📍 Initial Pilot Areas

The initial Chennai pilot dataset includes five areas:

1. Velachery
2. Adyar
3. T Nagar
4. Saidapet
5. Perungudi

These areas are used for initial geographic reference and prototype testing. Their reference coordinates should not be interpreted as confirmed flood locations.

## 🛠️ Technology Stack

The application uses the technologies configured in the existing project.

- **Frontend:** React / TypeScript (if present in the generated project)
- **Backend:** Existing configured backend framework
- **AI:** Google Gemini API
- **Object Detection:** Google Cloud Vision API (optional)
- **Database:** Existing configured database
- **Mapping:** Existing interactive map integration
- **Geospatial Data:** CSV, GeoJSON and KML

## 🏗️ System Workflow

1. Collect disaster-related images and geographic datasets.
2. Upload images or import geographic data.
3. Perform AI-powered image analysis.
4. Assess visible damage and potential hazards.
5. Associate available coordinates with incidents.
6. Analyse surrounding infrastructure and emergency facilities.
7. Prioritize incidents based on available evidence.
8. Generate AI-assisted emergency response recommendations.
9. Display results through the dashboard and interactive map.

## 📂 Project Structure

The exact folder structure depends on the generated application. A typical structure may look like:

```text
ResQAI-Chennai/
│
├── frontend/
├── backend/
├── public/
├── src/
├── uploads/
├── tests/
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

## ⚙️ Installation and Setup

### Prerequisites

- Node.js (LTS)
- npm
- Git
- Visual Studio Code

### 1. Clone the repository

```bash
git clone YOUR_GITHUB_REPOSITORY_URL
```

### 2. Navigate to the project folder

```bash
cd ResQAI-Chennai
```

### 3. Install dependencies

```bash
npm install
```

### 4. Configure environment variables

Create a `.env` file using the provided `.env.example`.

Add the required API credentials according to your application's configuration.

Never upload API keys or secret values to GitHub.

### 5. Start the application

```bash
npm run dev
```

Use the local URL displayed in the terminal to access the application.

**Note:** If the project has a separate backend, follow its installation and startup instructions as well.

## 🗺️ Chennai Dataset

The initial prototype uses a lightweight five-area Chennai reference dataset.

Additional geographic datasets can be imported to support:
- Historical flood locations
- Waterbodies
- Stormwater drains
- Roads
- Hospitals and health centres
- Fire stations
- Emergency shelters

Historical datasets must remain distinguishable from live incident information.

## 🔐 Security and Data Reliability

- API credentials must be stored securely.
- Uploaded files should be validated.
- Geographic coordinates must be checked before mapping.
- Simulated information must be clearly labelled.
- Historical information must not be presented as live flooding.
- AI-generated assessments should be reviewed before real-world emergency decisions.

## 🚧 Development Status

**Current development stage: Phase 3 completed / Phase 4 pending.**

The project is being developed incrementally, with ongoing improvements to dataset integration, agent functionality, validation, testing, and deployment readiness.

## 🔮 Future Enhancements

- Improved satellite and drone image analysis.
- More accurate georeferencing using image metadata.
- Expanded Chennai geographic dataset coverage.
- Real-time data integrations where accessible.
- Advanced flood-risk assessment.
- Optimized emergency route recommendations.
- Mobile-friendly citizen incident reporting.
- Multilingual accessibility.

## 🌍 Expected Impact

ResQAI Chennai aims to support:

- Faster identification of potential flood hazards.
- Better situational awareness.
- More informed emergency resource prioritization.
- Improved geographic visualization.
- Data-supported disaster response planning.

## ⚠️ Disclaimer

ResQAI Chennai is a prototype intended for demonstration and research purposes. AI-generated assessments and recommendations are decision-support information, not verified emergency instructions. Real-world response decisions require confirmation from authorized emergency personnel.

## 👩‍💻 Project Type

Individual Hackathon Project

**Project Name:** ResQAI Chennai  
**Domain:** Agentic AI | Disaster Management | Urban Flood Monitoring | Geospatial Intelligence

---

*Building smarter disaster assessment and emergency response solutions with AI.*
