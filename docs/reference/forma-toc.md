# Autodesk Forma – modül başlıkları (referans)

Kaynak: Autodesk Forma yardım içindekiler tablosu (2026-11-30 itibarıyla), mobil uygulamaya özgü
başlıklar çıkarıldı. Yalnızca **özellik envanteri** olarak kullanılır; kapsam ve durum için
`docs/kapsam-forma.md`.

- Build: `https://help.autodesk.com/view/BUILD/ENU/data/toctree.json`
  (RFIs, Meetings, Issues, Forms, Administration)
- Data Management: `https://help.autodesk.com/view/DOCS/ENU/data/toctree.json`
  (Files, Reviews, Transmittals)
- Build Essentials (`BESS`) bu modüllerin bir alt kümesidir (RFI/Meetings/Reviews/Transmittals yok).

Sayfa adresi: `https://help.autodesk.com` + JSON'daki `ln` alanı. Okumak için bulut ortamında
`help.autodesk.com` izinli olmalı (ortam `cde`); Python'da proxy (`HTTPS_PROXY`) ve
`/root/.ccr/ca-bundle.crt` ile `urllib` kullanılır.

## Administration (Build)

## Files (Data Management)

- Getting Started with Files
  - About Files
  - Organize Files with Folders
    - Move For the Field Folder to Project Files
  - Manage Folder Permissions
    - Project Member Folder Permission Levels
    - Project Administrator Permission Levels and Settings
    - Folder Permission Report
  - Files Notifications
- Upload Files or Folders
  - Upload Linked Files
  - About the Bulk Upload Tool
    - Download and Install the Bulk Upload Tool
    - Supported File Types and Limitations
    - Upload Files Without References
    - Upload Files With References
    - Bulk Upload States and Errors
    - In Progress and Completed Uploads Details
  - Supported Files on Web
  - Supported DWF, DWG and RVT Fonts
  - Process for Viewing
  - Changes to Viewing Files Uploaded by Desktop Connector FAQ
- File and Folder Actions
  - Add Files to Packages
  - View File or Folder Details
  - Copy Files
  - Submit for Review
  - Create Transmittal
  - Delete or Restore Files and Folders
  - Download Source Files
  - Edit Attribute Values
  - Export Files
  - Export Files Log
  - Lock or Unlock Files
  - Make Previous Version of File Current
  - Move Files or Folders
  - Rename Files or Folders
  - Subscribe to Folder
  - View File Activities
  - View Version History
  - Publish to Sheets or Specifications
- View Files on Web
  - Viewing Toolbar
    - Object Colors
    - Sectioning Tools
    - Viewer Settings
  - Navigation Toolbar
    - Viewpoints
    - Model Browser
  - Markups
    - Markups Toolbar
    - Create and Style Markups
    - Copy and Paste Markups
    - Markup Promotion to New File Versions
    - View and Filter Markups
    - Work with Stamps
    - Photos, Issues, and Measurement Markups
    - Issues List View in Files
    - Markup References
    - Markups Shortcuts
    - Markups Permissions
    - Markups on Touch-Enabled Devices
  - Civil Tools
    - Work with Civil 3D Drawings
    - Use Civil Tools in Autodesk Forma
    - Work with IFC 4.3 Files
    - Civil Tools Panel Reference
  - Search Sets
    - Create, Import, and Use Search Sets
    - Manage Search Sets
    - Search Sets FAQ
  - More Viewer Tools
    - About the ViewCube
    - Search Text in 2D Files
    - Compare Files
    - Use the More Menu in the Viewer
  - Hypermodel
    - Align 2D Drawing to 3D Model
    - Place Me
    - Mini-map
  - Viewer Settings
  - Viewer FAQ
- Malware Detected Files
- File Attributes
  - Project-Level File Attributes
  - Folder-Level File Attributes
  - Create, Edit and Delete Custom Attributes
- File Naming Standards
  - Naming Standards Settings
  - Create Naming Standards
    - Import and Export Naming Standards
    - Resolve Naming Standard Attribute Conflicts
  - Apply Naming Standards to Folders
  - Edit Naming Standards
  - Validate Files Names and Required Attribute Values
  - The File Holding Area
  - Status Codes
  - Revision Codes
- File Packages
  - Create Packages and Add Files
  - View and Manage Packages
  - Manage and Consume Files in Packages
  - Search and Filter Packages
  - Package Managers
  - Packages Permissions
- Smart Controls
  - Smart Controls Limitations
  - Turn on Smart Controls
  - Create Smart Controls
  - View and Manage Smart Controls
  - Files in Smart Controls
  - Smart Controls Permissions
  - Sync and Download Files
- Search and Filter Files
  - Saved Searches
  - Share Saved Searches
  - Search Deleted Items
- Share Files and Folders
  - Share Files and Folders with Project Members
  - Share Files and Folders with Anyone with the Link
  - Share Files and Folders with Another Project
- Work with Microsoft® 365 Files
- Work with DWG Files
  - Open DWG Files in AutoCAD Web App
  - Update DWG Xrefs in the Files Viewer
  - Manage AutoCAD Support Files
- Automated Drawing Extraction
  - Drawing Authoring Guide
    - How to Format Callouts for Automatic Hyperlinking
  - Create and Edit Title Block Templates
  - Extract Pages and Attributes Workflow
    - Select Title Block Template
    - Review and Edit Attributes
    - Save Extracted Files
  - Automatic Hyperlinks and Settings
  - Automated Drawing Extraction FAQ
- Data Exchanges
  - Prepare Revit Files for Data Exchanges in Forma Data Management
  - Create Data Exchanges in Forma Data Management
  - Data Exchanges and Connectors
  - Data Exchanges in Forma Data Management FAQ
- About Datasets
- Upgrade Revit Cloud Models
- Files Settings
  - Scan for Duplicate Files
  - Revision Label
  - Advanced File Settings
- Automatically Trigger Reviews from Files
- Additional Tools
  - Autodesk Replication Tool
  - Autodesk Validation Tool

## Reviews (Data Management)

- Getting Started with Reviews
  - About Reviews
  - Visual Workflow: Approval Workflows and Reviews
  - Create and Edit Approval Workflows
  - Reviews Notifications
  - Reviews Permissions
- Create a Review
- Review and Approve Files
- Edit Reviews
- Send Review Back to Previous Step
- Send Review Back to Initiator
- Skip Review Steps
- Void Reviews
- Archive Closed and Void Reviews
- Send Notifications or Create Transmittals from Closed Reviews
- Export Reviews Report
- Review Level Activities
- Reviews FAQ and Review File Statuses

## Transmittals (Data Management)

- About Transmittals
- Transmittals Settings
- Create Transmittals
- Recipient Settings and Add Recipients to Sent Transmittals
- View and Manage Transmittals
- Transmittals Permissions
- Transmittals Notifications

## RFIs (Build)

- Getting Started with RFIs
  - Getting Started with RFIs in Forma Build
  - Getting Started with RFIs for Administrators
  - Getting Started with RFIs for Team Members
  - RFI Best Practices
- Work with RFIs
  - Create an RFI
  - Process RFI
  - Export RFIs
  - Search and Filter RFIs
- RFIs Administration
  - RFI Permissions
  - RFI Types
  - Advanced RFI Settings
  - Custom RFI Fields
  - Autodesk AI-Powered Assistant Legal Disclaimer
- Getting Started with Sharing RFIs Through Bridge
  - Introduction and Overview
    - Sharing RFIs Through Bridge Overview
    - What's Shared in Target Projects
  - Working Features
    - Establish Bridge Connections for RFI Sharing
    - Share Closed RFIs Through Bridge
    - Configure Default RFI Sharing Targets
    - View RFIs Shared Through Bridge
    - Reshare RFIs Through Bridge
    - Chains of Bridged Projects
    - Filter Shared RFIs
  - Administrative Features
    - Limits on RFIs Shared Through Bridge
    - RFIs in Unbridged Projects
    - RFI Sharing Indicators
    - Reports for RFIs Shared Through Bridge
  - System Communications and Tracking
    - Activity Log for RFIs Shared Through Bridge
    - Email Notifications for Shared RFIs
- RFI Email Notifications and Replies

## Meetings (Build)

- Getting Started with Meetings
  - About Meetings
  - Getting Started with Meetings for Administrators
  - Meetings Notifications
  - Meetings Permissions
- Working with Meetings
  - Create Meetings
    - Create Meetings from Templates
    - Video Conference Links
    - Meeting References
  - During Meetings
  - Manage Meetings
  - Filter Meetings and Items

## Issues (Build)

- Getting Started with Issues
  - About Issues
  - Issues Settings
  - Getting Started with Issues for Administrators
  - Issues Navigation Basics
  - Issues Notifications
- Create Issues
  - Import Issues
  - Issue Statuses
  - Issue Watchers
- Issues Settings
  - Issue Categories and Types
    - Manage Fields in Issue Types
    - Locked Issues Categories and Types
  - Issue Custom Fields
  - Issue Permissions
    - Issue Visibility by Type
  - Issue Root Causes
  - Issue Templates
  - Issue Statuses Settings
- Search, Sort, and Filter Issues
  - Saved and Quick Filters
- Edit, Publish, Unpublish, and Comment on Issues
- Delete and Restore Issues
- Work with Issues in the Viewer
  - Markups
  - View Connected Issue Pins in Other Views
- Issues References and Attachments
- Export Issues and Issues Reports
- Import Issues from BCF File
  - About BCF File Format
  - Troubleshooting Problems with BCF Issue Export and Import
- GPS Locations on Issues
  - GPS Locations on Issues on Web
- Issues - FAQ and Troubleshooting

## Forms (Build)

- Getting Started with Forms
  - About Forms
  - Forms Statuses
  - Forms Permissions
  - Forms Notifications
- Create Form Templates
  - Create a Form Template Using the Template Builder
    - Form Sections
    - Form Section Assignees
  - Create a Form Template from a Smart PDF
    - Use Smart Fields in Forms
    - Optimize and Troubleshoot PDF Forms
  - Import Form Templates
    - Import Form Templates from Build Projects
    - Import Form Templates from Autodesk Forma Library
    - Import Form Templates from PlanGrid Field Reports
    - Import Checklist Templates from BIM 360 Field Management
  - Collaboration Models in Forms
- Manage Form Templates
  - Edit and Delete Form Templates
  - Copy Form Templates
  - Organize Form Templates with Folders
  - Archive and Restore Form Templates
- Create, Fill Out, and Submit Forms
  - Fill Out and Submit Forms
    - Submit PDF Forms
    - Submit Forms with Sections and Questions
  - Forms Calendar View
  - Saved and Quick Filters in Forms
  - Form Activity Log
  - Form Comments
  - Form Attachments
  - Form References
    - Frequently Asked Questions about Form References
  - Weather in Forms
- Manage Forms
  - Navigate the Forms List View
  - Navigate the Forms Calendar View
  - Saved Filters in Forms
  - Rename Forms
  - Copy Forms
  - Reopen Forms
  - Archive and Restore Forms
  - Discard and Restore Forms
- Review Forms
- Export Forms
- Troubleshooting Forms
