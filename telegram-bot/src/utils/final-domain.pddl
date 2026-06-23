(define (domain student-sprints-pddlplus)
    (:requirements :typing :fluents :negative-preconditions :universal-preconditions)

    (:types 
        task student
    )

    (:predicates
        (not-started ?t - task)                 ;; Task has not started yet
        (executing ?t - task)                   ;; Task is currently in progress
        (completed ?t - task)                   ;; Task has been finished
        (depends-on ?t1 - task ?t2 - task)      ;; Task ?t1 depends on task ?t2
        
        (free ?s - student)                     ;; Student is available for assignment
        (assigned ?t - task ?s - student)       ;; Task is assigned to a specific student
        (sprint-active)                         ;; A sprint is currently running
        
        (needs-reset ?s - student)              ;; Student capacity must be reset for current sprint
    )

    (:functions
        (task-cost ?t - task)                   ;; Effort required to complete the task
        (time-spent ?t - task)                  ;; Elapsed execution time for the task

        (student-capacity ?s - student)         ;; Maximum points a student can handle per sprint
        (student-points-spent ?s - student)     ;; Points already committed by the student in current sprint
        (sprint-count)                          ;; Number of completed/started sprints

        ;; New functions to control sprint time
        (sprint-length)            ;; Maximum allowed sprint duration (constant)
        (sprint-time-elapsed)      ;; Current sprint clock (dynamic)
    )

    ;; --- Sprint logic ---

    ;; Starts a new sprint and flags all students for capacity reset.
    (:action start-sprint
        :parameters ()
        :precondition (not (sprint-active))
        :effect (and 
            (sprint-active)
            (increase (sprint-count) 1)
            (assign (sprint-time-elapsed) 0) ;; sprint clock starts at 0
            (forall (?s - student)
                (needs-reset ?s)
            )
        )
    )

    ;; Continuously advances the sprint clock while the sprint is active.
    (:process sprint-timer
        :parameters ()
        :precondition (sprint-active)
        :effect (increase (sprint-time-elapsed) (* #t 1.0))
    )

    ;; Resets one student's spent capacity at the beginning of a sprint.
    (:action reset-capacity
        :parameters (?s - student)
        :precondition (and 
            (sprint-active)
            (needs-reset ?s)
        )
        :effect (and
            (not (needs-reset ?s))
            (assign (student-points-spent ?s) 0)
        )
    )

    ;; Ends the sprint only when all students are free.
    (:action end-sprint
        :parameters ()
        :precondition (and 
            (sprint-active)
            (forall (?s - student) (free ?s))
        )
        :effect (not (sprint-active))
    )

    ;; --- Task logic ---

    ;; Starts a task if dependencies, capacity, and sprint-time constraints are satisfied.
    (:action start-task
        :parameters (?t - task ?s - student)
        :precondition (and
            (sprint-active)
            (not (needs-reset ?s))
            (not-started ?t)
            (free ?s)
            (forall (?dep - task)
                (or (not (depends-on ?t ?dep)) (completed ?dep))
            )
            ;; Capacity restriction (story points)
            (<= (+ (student-points-spent ?s) (task-cost ?t)) (student-capacity ?s))

            ;; maximum-time golden rule
            ;; Current sprint time + task duration cannot exceed sprint length
            (<= (+ (sprint-time-elapsed) (task-cost ?t)) (sprint-length))
        )
        :effect (and
            (not (not-started ?t))
            (executing ?t)
            (not (free ?s))
            (assigned ?t ?s)
            (assign (time-spent ?t) 0)
            (increase (student-points-spent ?s) (task-cost ?t))
        )
    )

    ;; Continuously increases the elapsed time of every executing task.
    (:process do-task
        :parameters (?t - task)
        :precondition (executing ?t)
        :effect (increase (time-spent ?t) (* #t 1.0))
    )

    ;; Completes a task once enough time has been spent and sprint limit is respected.
    (:action end-task
        :parameters (?t - task ?s - student)
        :precondition (and
            (executing ?t)
            (assigned ?t ?s)
            (>= (time-spent ?t) (task-cost ?t))
            ;; Additional safety: task cannot close if sprint time limit was exceeded
            (<= (sprint-time-elapsed) (sprint-length))
        )
        :effect (and
            (not (executing ?t))
            (completed ?t)
            (free ?s)
            (not (assigned ?t ?s))
        )
    )
)