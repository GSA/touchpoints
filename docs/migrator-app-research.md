This is a research and brainstorming project. As you can see, this project has a deployment pipeline that targets the Cloud Foundry
based Cloud.gov environment. The deployment workflow runs a db migration job and, if it succeeds, then runs jobs to deploy the new code. We must preserve
this sequencing.

The problem is that the migration job adds about 2 minutes to each deployment, even if there are no migrations to run. Nearly all
of this time is spent in the staging phase. The entire deployment takes about 9 minutes. That is a long time to wait. I would like
us to brainstorm ways to reduce that time. I think the migration job is a good candidate for shaving off time but I'm open to other
suggestions.

One approach for brainstorming speed-up ideas could be to look at other Github projects that deploy to Cloud.gov and see how they handle
db migrations.

Where should we start?