// GraphQL documents for https://api.typst.app/v1/graphql.

const AGENT_FIELDS = `
  fragment CoreAgentFields on Agent {
    id
    name
    avatar
  }
`;

const FILE_FIELDS = `
  fragment CoreFileFields on File {
    id
    name
    isMultiplayable
    lastChange {
      date
    }
    size
    version
    magicKind
    etag
  }
`;

const PROJECT_FIELDS = `
  ${AGENT_FIELDS}
  fragment CoreProjectFields on Project {
    id
    name
    created
    modified
    owner {
      ...CoreAgentFields
    }
    access {
      canWrite
      canReview
      canManage
    }
    folder {
      id
    }
  }
`;

export const SESSION_QUERY = `
  query TypstSession {
    user {
      id
      name
      email {
        id
        address
        confirmed
      }
    }
  }
`;

export const DASHBOARD_CONTENT_QUERY = `
  ${PROJECT_FIELDS}
  query DashboardContent {
    user {
      id
      name
      email {
        id
        address
        confirmed
      }
      projects {
        ...CoreProjectFields
      }
      externalProjects {
        ...CoreProjectFields
      }
    }
  }
`;

export const PROJECT_FILES_QUERY = `
  ${AGENT_FIELDS}
  ${FILE_FIELDS}
  query ProjectFiles($projectId: ID!) {
    project(id: $projectId) {
      id
      name
      modified
      owner {
        ...CoreAgentFields
      }
      shareLinkReadOnly
      shareLinkReviewOnly
      shareLinkReadWrite
      access {
        canReview
        canWrite
        canManage
      }
      previewed
      pinnedVersion
      settings
      files {
        ...CoreFileFields
      }
    }
    user {
      id
      name
      email {
        id
        address
      }
    }
  }
`;

export const CREATE_PROJECT_MUTATION = `
  ${PROJECT_FIELDS}
  mutation CreateProjectMutation(
    $name: String!
    $owner: ID
    $files: [NewTypstFile!]
    $folder: ID
    $pinnedVersion: String
  ) {
    createProject(
      name: $name
      owner: $owner
      files: $files
      folder: $folder
      pinnedVersion: $pinnedVersion
    ) {
      ...CoreProjectFields
    }
  }
`;

export const DELETE_PROJECT_MUTATION = `
  mutation DeleteProjectMutation($id: ID!) {
    deleteProject(id: $id)
  }
`;

export const UPDATE_FILES_MUTATION = `
  mutation UpdatesFileMutation($projectId: ID!, $updates: [FileUpdate!]!) {
    updateFiles(projectId: $projectId, updates: $updates) {
      id
      name
    }
  }
`;

export const DELETE_FILES_MUTATION = `
  mutation DeleteFilesMutation($projectId: ID!, $ids: [ID!]!) {
    deleteFiles(projectId: $projectId, ids: $ids)
  }
`;
